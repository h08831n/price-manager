// Database-driven Scheduler Engine
import { db } from '../db/database';
import { executePriceTable } from './tableExecution';

function getTimeInTimezone(date: Date, timeZone: string): { timeStr: string; dayOfWeek: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'Asia/Tehran',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short'
    }).formatToParts(date);
    const hourRaw = parts.find((p) => p.type === 'hour')?.value || '00';
    const hour = hourRaw === '24' ? '00' : hourRaw.padStart(2, '0');
    const minute = (parts.find((p) => p.type === 'minute')?.value || '00').padStart(2, '0');
    const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return { timeStr: `${hour}:${minute}`, dayOfWeek: weekdayMap[weekday] ?? date.getDay() };
  } catch {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return { timeStr: `${h}:${m}`, dayOfWeek: date.getDay() };
  }
}

export class SchedulerWorker {
  private timer: NodeJS.Timeout | null = null;
  private isTickRunning = false;

  public start(intervalMs: number = 30000) {
    if (this.timer) return;
    console.log('⏱️ Database-driven Scheduler worker started (interval: 30s)');
    this.timer = setInterval(() => {
      this.tick().catch((err) => console.error('Scheduler tick error:', err));
    }, intervalMs);

    // Initial check shortly after startup (after server warm-up settles)
    setTimeout(() => {
      this.tick().catch((err) => console.error('Initial scheduler tick error:', err));
    }, 15000);
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async tick() {
    if (this.isTickRunning) return;
    this.isTickRunning = true;

    try {
      const schema = db.getSchema();
      const settings = schema.global_settings;
      const now = new Date();
      const { timeStr: currentTimeStr, dayOfWeek } = getTimeInTimezone(now, settings.timezone || 'Asia/Tehran');

      // Check Friday rule (0 is Sunday, 5 is Friday)
      if (dayOfWeek === 5 && !settings.friday_enabled) {
        return; // Friday disabled
      }

      const todayDateStr = now.toISOString().split('T')[0];

      // Working hours check
      if (currentTimeStr < settings.working_hours_start || currentTimeStr > settings.working_hours_end) {
        return; // Outside working hours
      }

      // Check each active Price Table
      for (const table of schema.price_tables) {
        if (!table.active) continue;

        // Check daily table run record
        let dailyTable = schema.daily_table_runs.find(
          (d) => d.price_table_id === table.id && d.run_date === todayDateStr
        );

        if (!dailyTable) {
          dailyTable = {
            id: db.getNextId('daily_table_runs'),
            price_table_id: table.id,
            run_date: todayDateStr,
            status: 'PENDING',
            attempt_count: 0
          };
          schema.daily_table_runs.push(dailyTable);
          db.save();
        }

        // If table already completed or exhausted today, skip
        if (dailyTable.status === 'COMPLETED' || dailyTable.status === 'FAILED') continue;

        const activeSources = schema.table_sources.filter(
          (ts) => ts.price_table_id === table.id && ts.active
        );
        if (activeSources.length === 0) continue;

        const sourceStates = activeSources.map((source) => ({
          source,
          ds: schema.daily_source_runs.find(
            (d) => d.price_table_id === table.id && d.table_source_id === source.id && d.run_date === todayDateStr
          )
        }));

        // Sources that still need checking today:
        // Never re-run sources that have already UPDATED / DONE / fresh today — prevents repeated last_update_time updates until working_hours_end.
        const pendingSources = sourceStates
          .filter(({ source, ds }) => {
            if (!ds) return true;
            if (ds.status === 'UPDATED' || ds.status === 'DONE' || ds.fresh) return false;
            const effectiveMax = source.max_attempts_override ?? table.max_attempts;
            if (effectiveMax && ds.attempt_count >= effectiveMax) return false;
            return ds.status === 'PENDING' || ds.status === 'NOT_UPDATED' || ds.status === 'FAILED';
          })
          .map(({ source }) => source);

        if (pendingSources.length === 0) {
          const anyUpdated = sourceStates.some(({ ds }) => ds && (ds.status === 'UPDATED' || ds.status === 'DONE' || ds.fresh));
          dailyTable.status = anyUpdated ? 'COMPLETED' : 'FAILED';
          dailyTable.completed_at = now.toISOString();
          db.save();
          continue;
        }

        // 1. Initial Start Time Trigger (e.g. 11:00)
        if (dailyTable.attempt_count === 0 && currentTimeStr >= table.start_time) {
          console.log(`⏰ Scheduled initial run for table «${table.name}» at ${currentTimeStr}`);
          dailyTable.attempt_count = 1;
          dailyTable.last_attempt_at = now.toISOString();
          db.save();

          await executePriceTable(table.id, {
            triggerType: 'SCHEDULED',
            attemptNumber: 1
          });
          continue;
        }

        // 2. Retry Logic: Only retry if under max_attempts and interval has passed
        if (dailyTable.attempt_count >= table.max_attempts) {
          const anyUpdated = sourceStates.some(({ ds }) => ds && (ds.status === 'UPDATED' || ds.status === 'DONE' || ds.fresh));
          dailyTable.status = anyUpdated ? 'COMPLETED' : 'FAILED';
          dailyTable.completed_at = now.toISOString();
          db.save();
          continue;
        }

        if (dailyTable.last_attempt_at && dailyTable.attempt_count < table.max_attempts) {
          const lastAttemptTime = new Date(dailyTable.last_attempt_at).getTime();
          const intervalMs = (table.retry_interval_minutes || settings.default_retry_interval) * 60 * 1000;

          if (now.getTime() - lastAttemptTime >= intervalMs) {
            console.log(`🔁 Scheduled retry #${dailyTable.attempt_count + 1} for table «${table.name}»`);
            dailyTable.attempt_count += 1;
            dailyTable.last_attempt_at = now.toISOString();
            db.save();

            await executePriceTable(table.id, {
              triggerType: 'RECHECK',
              attemptNumber: dailyTable.attempt_count
            });
          }
        }
      }
    } catch (err) {
      console.error('Error during scheduler tick:', err);
    } finally {
      this.isTickRunning = false;
    }
  }
}

export const scheduler = new SchedulerWorker();
