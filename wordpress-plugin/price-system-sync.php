<?php
/**
 * Plugin Name: Price System Collector Synchronizer
 * Plugin URI: https://example.com/price-system
 * Description: Custom secure REST API for automated WooCommerce product price synchronization from Price Collector System.
 * Version: 1.1.0
 * Author: Price System Architecture Team
 * Text Domain: price-system-sync
 * Domain Path: /languages
 */

if (!defined('ABSPATH')) {
    exit; // Exit if accessed directly
}

class PriceSystemSyncPlugin {
    const API_NAMESPACE = 'price-system/v1';

    public function __construct() {
        add_action('rest_api_init', array($this, 'register_rest_routes'));
        add_action('admin_menu', array($this, 'add_admin_menu'));
        add_action('admin_init', array($this, 'register_settings'));
    }

    /**
     * Register REST API routes
     */
    public function register_rest_routes() {
        // Bulk Update Endpoint
        register_rest_route(self::API_NAMESPACE, '/bulk-update', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_bulk_update'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Single Product Update Endpoint
        register_rest_route(self::API_NAMESPACE, '/update', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_single_update'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Sync Factories / Producers Endpoint
        register_rest_route(self::API_NAMESPACE, '/sync-factories', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_sync_factories'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Sync Price Tables Endpoint
        register_rest_route(self::API_NAMESPACE, '/sync-tables', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_sync_tables'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Update Table Last Update Time Endpoint
        register_rest_route(self::API_NAMESPACE, '/update-table-time', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_update_table_time'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Comprehensive Products Sync & Connect Endpoint
        register_rest_route(self::API_NAMESPACE, '/sync-products', array(
            'methods'  => 'POST',
            'callback' => array($this, 'handle_sync_products'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Test Connection & Health Check Endpoint
        register_rest_route(self::API_NAMESPACE, '/test-connection', array(
            'methods'  => array('GET', 'POST'),
            'callback' => array($this, 'handle_test_connection'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        // Fetch Destination Data (Export WordPress & WooCommerce entities to Price Collector)
        register_rest_route(self::API_NAMESPACE, '/fetch-destination-data', array(
            'methods'  => array('GET', 'POST'),
            'callback' => array($this, 'handle_fetch_destination_data'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        register_rest_route(self::API_NAMESPACE, '/fetch-products', array(
            'methods'  => array('GET', 'POST'),
            'callback' => array($this, 'handle_fetch_destination_data'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));

        register_rest_route(self::API_NAMESPACE, '/fetch-factories', array(
            'methods'  => array('GET', 'POST'),
            'callback' => array($this, 'handle_fetch_factories'),
            'permission_callback' => array($this, 'verify_api_token'),
        ));
    }

    /**
     * Handle Test Connection
     */
    public function handle_test_connection($request) {
        return new WP_REST_Response(array(
            'success' => true,
            'status'  => 'connected',
            'message' => 'ارتباط با موفقیت برقرار شد. وب‌سایت وردپرس آماده دریافت و همگام‌سازی است.',
            'site_name' => get_bloginfo('name'),
            'site_url'  => get_bloginfo('url'),
            'woocommerce_active' => class_exists('WooCommerce'),
            'timestamp' => current_time('mysql'),
        ), 200);
    }

    /**
     * Token-based authentication
     */
    public function verify_api_token($request) {
        $configured_token = defined('PRICE_SYSTEM_API_TOKEN') ? PRICE_SYSTEM_API_TOKEN : get_option('price_system_api_token', '');
        
        if (empty($configured_token)) {
            return new WP_Error('auth_not_configured', 'API token is not configured on WordPress.', array('status' => 500));
        }

        $auth_header = $request->get_header('authorization');
        if (empty($auth_header)) {
            return new WP_Error('missing_token', 'Authorization header is missing.', array('status' => 401));
        }

        if (preg_match('/Bearer\s+(\S+)/i', $auth_header, $matches)) {
            $provided_token = $matches[1];
            if (hash_equals($configured_token, $provided_token)) {
                return true;
            }
        }

        return new WP_Error('invalid_token', 'Invalid authorization token.', array('status' => 403));
    }

    /**
     * Resolve actual WordPress `price` post ID using explicit ID, table name, or connected products
     */
    private function resolve_price_table_post_id($candidate_id, $params = array(), $product_post_ids = array()) {
        static $resolved_cache = array();
        static $all_price_post_ids = null;

        $table_name_key = !empty($params['table_name']) ? sanitize_text_field($params['table_name']) : '';
        $first_pid_key = !empty($product_post_ids) ? intval($product_post_ids[0]) : 0;
        $cache_key = implode('|', array(
            intval($candidate_id),
            isset($params['table_destination_id']) ? intval($params['table_destination_id']) : 0,
            isset($params['destination_id']) ? intval($params['destination_id']) : 0,
            isset($params['id']) ? intval($params['id']) : 0,
            $table_name_key,
            $first_pid_key,
        ));
        if (array_key_exists($cache_key, $resolved_cache)) {
            return $resolved_cache[$cache_key];
        }

        $ids_to_check = array_filter(array(
            intval($candidate_id),
            isset($params['table_destination_id']) ? intval($params['table_destination_id']) : 0,
            isset($params['destination_id']) ? intval($params['destination_id']) : 0,
            isset($params['id']) ? intval($params['id']) : 0,
        ));

        foreach ($ids_to_check as $cid) {
            if ($cid > 0) {
                $p = get_post($cid);
                if ($p && $p->post_type === 'price') {
                    $resolved_cache[$cache_key] = $cid;
                    return $cid;
                }
            }
        }

        // Check by table name if provided
        if ($table_name_key !== '') {
            $matching_tables = get_posts(array(
                'post_type'              => 'price',
                'post_status'            => array('publish', 'draft', 'pending', 'private'),
                'title'                  => $table_name_key,
                'posts_per_page'         => 1,
                'fields'                 => 'ids',
                'no_found_rows'          => true,
                'update_post_meta_cache' => false,
                'update_post_term_cache' => false,
            ));
            if (!empty($matching_tables)) {
                $found_id = intval($matching_tables[0]);
                $resolved_cache[$cache_key] = $found_id;
                return $found_id;
            }
        }

        // Check via connected product post_ids
        if (!empty($product_post_ids)) {
            foreach ($product_post_ids as $pid) {
                $pid = intval($pid);
                if ($pid <= 0) continue;
                $associated_tbl = intval(get_post_meta($pid, '_price_system_table_id', true));
                if ($associated_tbl > 0) {
                    $tp = get_post($associated_tbl);
                    if ($tp && $tp->post_type === 'price') {
                        $resolved_cache[$cache_key] = $associated_tbl;
                        return $associated_tbl;
                    }
                }
            }

            // Inspect all 'price' post IDs (cached statically per request, lightweight query)
            if ($all_price_post_ids === null) {
                $all_price_post_ids = get_posts(array(
                    'post_type'              => 'price',
                    'post_status'            => array('publish', 'draft', 'pending', 'private'),
                    'posts_per_page'         => -1,
                    'fields'                 => 'ids',
                    'no_found_rows'          => true,
                    'update_post_meta_cache' => false,
                    'update_post_term_cache' => false,
                ));
            }

            if (!empty($all_price_post_ids)) {
                $first_pid = intval($product_post_ids[0]);
                $first_company = ($first_pid > 0 && taxonomy_exists('company')) ? wp_get_post_terms($first_pid, 'company', array('fields' => 'ids')) : array();
                $first_cats = ($first_pid > 0 && taxonomy_exists('product_cat')) ? wp_get_post_terms($first_pid, 'product_cat', array('fields' => 'ids')) : array();

                if (function_exists('get_field')) {
                    foreach ($all_price_post_ids as $pp_id) {
                        $pp_id = intval($pp_id);
                        $acf_products = get_field('products', $pp_id);
                        if (!empty($acf_products) && is_array($acf_products)) {
                            foreach ($acf_products as $row) {
                                $prod_item = isset($row['products_product']) ? $row['products_product'] : (is_numeric($row) ? $row : null);
                                $item_id = ($prod_item instanceof WP_Post) ? $prod_item->ID : (is_numeric($prod_item) ? intval($prod_item) : 0);
                                if ($item_id > 0 && in_array($item_id, $product_post_ids)) {
                                    $resolved_cache[$cache_key] = $pp_id;
                                    return $pp_id;
                                }
                            }
                        }
                    }
                }

                // Fallback: taxonomy match (company + product_cat)
                if (!empty($first_company) && !empty($first_cats) && !is_wp_error($first_company) && !is_wp_error($first_cats)) {
                    foreach ($all_price_post_ids as $pp_id) {
                        $pp_id = intval($pp_id);
                        $t_company = wp_get_post_terms($pp_id, 'company', array('fields' => 'ids'));
                        $t_cats = wp_get_post_terms($pp_id, 'product_cat', array('fields' => 'ids'));
                        if (
                            !is_wp_error($t_company) && !empty($t_company) &&
                            !is_wp_error($t_cats) && !empty($t_cats) &&
                            array_intersect($first_company, $t_company) &&
                            array_intersect($first_cats, $t_cats)
                        ) {
                            $resolved_cache[$cache_key] = $pp_id;
                            return $pp_id;
                        }
                    }
                }
            }
        }

        // Last resort: return candidate ID if post exists at all
        foreach ($ids_to_check as $cid) {
            if ($cid > 0 && get_post($cid)) {
                $resolved_cache[$cache_key] = $cid;
                return $cid;
            }
        }

        $resolved_cache[$cache_key] = 0;
        return 0;
    }

    /**
     * Update `last_update_time` post meta and selectively clear table & related taxonomy caches
     */
    private function apply_table_last_update_time($price_table_id, $timestamp, $requested_cache_version = 0, $purge_all = false) {
        global $wpdb;

        if ($price_table_id <= 0) {
            return false;
        }

        $timestamp = intval($timestamp) > 0 ? intval($timestamp) : time();
        update_post_meta($price_table_id, 'last_update_time', $timestamp);

        $current_v = (int) get_post_meta($price_table_id, '_price_table_cache_v', true);
        if ($current_v < 1) $current_v = 1;
        $next_v = max($current_v + 1, intval($requested_cache_version));
        update_post_meta($price_table_id, '_price_table_cache_v', $next_v);

        clean_post_cache($price_table_id);

        // Delete exact transient + all generateDataTable hashed transients: price_{$id}_v...
        delete_transient('price_' . $price_table_id);
        if (isset($wpdb) && !empty($wpdb->options)) {
            $like1 = $wpdb->esc_like('_transient_price_' . $price_table_id . '_') . '%';
            $like2 = $wpdb->esc_like('_transient_timeout_price_' . $price_table_id . '_') . '%';
            $wpdb->query($wpdb->prepare(
                "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
                $like1,
                $like2
            ));
        }

        wp_cache_delete('price_' . $price_table_id, 'price_table');
        if (function_exists('wp_cache_flush_group')) {
            @wp_cache_flush_group('price_table');
        }

        // Purge only this table and its related taxonomy pages (avoid full-site purge per table)
        try {
            do_action('litespeed_purge_post', $price_table_id);
            foreach (array('product_cat', 'company') as $tax) {
                if (taxonomy_exists($tax)) {
                    $term_ids = wp_get_post_terms($price_table_id, $tax, array('fields' => 'ids'));
                    if (!is_wp_error($term_ids) && !empty($term_ids)) {
                        foreach ($term_ids as $tid) {
                            do_action('litespeed_purge_tax', intval($tid));
                            $term_link = get_term_link(intval($tid), $tax);
                            if (!is_wp_error($term_link) && !empty($term_link)) {
                                do_action('litespeed_purge_url', $term_link);
                            }
                        }
                    }
                }
            }
            if ($purge_all === true) {
                do_action('litespeed_purge_all');
            }
            if (function_exists('rocket_clean_post')) {
                rocket_clean_post($price_table_id);
            }
            if (function_exists('w3tc_flush_post')) {
                w3tc_flush_post($price_table_id);
            }
            do_action('price_system_table_time_updated', $price_table_id, $timestamp, $next_v);
        } catch (\Throwable $e) {
            // Non-fatal cache hook error
        }

        return $next_v;
    }

    /**
     * Safely update WooCommerce product price fields without redundant meta + save() double writes
     */
    private function update_woocommerce_product_price($post_id, $new_price) {
        $new_price_str = (string) $new_price;
        $handled_by_wc = false;

        if (function_exists('wc_get_product')) {
            try {
                $wc_product = wc_get_product($post_id);
                if ($wc_product) {
                    $changed = false;
                    $cur_regular = $wc_product->get_regular_price();
                    if ($cur_regular === '' || abs(floatval($cur_regular) - floatval($new_price)) > 0.0001) {
                        $wc_product->set_regular_price($new_price_str);
                        $changed = true;
                    }
                    if ($wc_product->get_sale_price() !== '') {
                        $wc_product->set_sale_price('');
                        $changed = true;
                    }
                    $cur_price = $wc_product->get_price();
                    if ($cur_price === '' || abs(floatval($cur_price) - floatval($new_price)) > 0.0001) {
                        $wc_product->set_price($new_price_str);
                        $changed = true;
                    }
                    if ($changed) {
                        $wc_product->save();
                        if ($wc_product->is_type('variation') && $wc_product->get_parent_id() && class_exists('WC_Product_Variable')) {
                            WC_Product_Variable::sync($wc_product->get_parent_id());
                        }
                    }
                    $handled_by_wc = true;
                    if (!$changed) {
                        return;
                    }
                }
            } catch (\Throwable $e) {
                $handled_by_wc = false;
            }
        }

        if (!$handled_by_wc) {
            $cur_reg = get_post_meta($post_id, '_regular_price', true);
            if ($cur_reg === '' || abs(floatval($cur_reg) - floatval($new_price)) > 0.0001) {
                update_post_meta($post_id, '_regular_price', $new_price);
            }
            $existing_sale = get_post_meta($post_id, '_sale_price', true);
            if ($existing_sale !== '' && $existing_sale !== false) {
                delete_post_meta($post_id, '_sale_price');
            }
            $cur_meta_price = get_post_meta($post_id, '_price', true);
            if ($cur_meta_price === '' || abs(floatval($cur_meta_price) - floatval($new_price)) > 0.0001) {
                update_post_meta($post_id, '_price', $new_price);
            }
        }

        if (function_exists('wc_delete_product_transients')) {
            wc_delete_product_transients($post_id);
        }
        clean_post_cache($post_id);
    }

    /**
     * Handle Bulk Update of Product Prices
     */
    public function handle_bulk_update($request) {
        $params = $request->get_json_params();

        $raw_table_id = isset($params['price_table_id']) ? intval($params['price_table_id']) : 0;
        $timestamp = !empty($params['last_update_time']) ? intval($params['last_update_time']) : time();
        $requested_cache_v = isset($params['cache_version']) ? intval($params['cache_version']) : 0;
        $products = isset($params['products']) && is_array($params['products']) ? $params['products'] : array();
        $product_post_ids = isset($params['product_post_ids']) && is_array($params['product_post_ids']) ? array_map('intval', $params['product_post_ids']) : array();

        foreach ($products as $p_item) {
            if (!empty($p_item['post_id'])) {
                $product_post_ids[] = intval($p_item['post_id']);
            }
        }
        $product_post_ids = array_values(array_unique(array_filter($product_post_ids)));

        $price_table_id = $this->resolve_price_table_post_id($raw_table_id, $params, $product_post_ids);

        if (empty($products) && $price_table_id <= 0) {
            return new WP_Error('invalid_payload', 'Products array or valid price_table_id is required.', array('status' => 400));
        }

        $updated_count = 0;
        $failed_count = 0;
        $results = array();

        foreach ($products as $item) {
            $post_id = isset($item['post_id']) ? intval($item['post_id']) : 0;
            $new_price = isset($item['price']) ? floatval($item['price']) : null;
            $base_price = isset($item['base_price']) ? floatval($item['base_price']) : null;
            if ($base_price === null || $base_price <= 0) {
                $base_price = isset($item['price_without_vat']) ? floatval($item['price_without_vat']) : null;
            }

            if ($post_id <= 0 || $new_price === null || $new_price <= 0) {
                $failed_count++;
                $results[] = array(
                    'post_id' => $post_id,
                    'success' => false,
                    'error'   => 'شناسه محصول یا قیمت نامعتبر است'
                );
                continue;
            }

            try {
                // Verify post exists and is a valid product
                $post = get_post($post_id);
                if (!$post || !in_array($post->post_type, array('product', 'product_variation'))) {
                    $failed_count++;
                    $results[] = array(
                        'post_id' => $post_id,
                        'success' => false,
                        'error'   => 'پست با این شناسه یافت نشد یا از نوع محصول ووکامرس نیست'
                    );
                    continue;
                }

                $old_price = floatval(get_post_meta($post_id, '_price', true));
                $price_changed = ($old_price <= 0) || (abs($new_price - $old_price) > 0.0001);
                $price_diff = ($price_changed && $old_price > 0 && $new_price > 0) ? abs($new_price - $old_price) : 0;
                $price_status = 0; // 0 = ثابت (Fixed)
                if ($price_changed && $old_price > 0 && $new_price > 0) {
                    if ($new_price > $old_price) {
                        $price_status = 2; // افزایش قیمت (Up arrow)
                    } elseif ($new_price < $old_price) {
                        $price_status = 1; // کاهش قیمت (Down arrow)
                    }
                }

                // Skip heavy WooCommerce CRUD save & cache clears when price has not changed
                if ($price_changed) {
                    $this->update_woocommerce_product_price($post_id, $new_price);
                }

                $existing_status = get_post_meta($post_id, 'price_status', true);
                if ($existing_status === '' || intval($existing_status) !== $price_status) {
                    update_post_meta($post_id, 'price_status', $price_status);
                }

                $existing_diff = get_post_meta($post_id, 'price_diff', true);
                if ($existing_diff === '' || abs(floatval($existing_diff) - $price_diff) > 0.0001) {
                    update_post_meta($post_id, 'price_diff', $price_diff);
                }

                update_post_meta($post_id, '_price_system_last_sync', current_time('mysql'));
                if ($price_table_id > 0 && intval(get_post_meta($post_id, '_price_system_table_id', true)) !== $price_table_id) {
                    update_post_meta($post_id, '_price_system_table_id', $price_table_id);
                }

                // MANDATORY: Always record sent price into charting_price even when price did not change
                $this->record_charting_price($post_id, $new_price, $base_price, $price_table_id, $timestamp);

                $updated_count++;
                $results[] = array(
                    'post_id'       => $post_id,
                    'old_price'     => $old_price,
                    'new_price'     => $new_price,
                    'price_status'  => $price_status,
                    'price_diff'    => $price_diff,
                    'price_changed' => $price_changed,
                    'success'       => true
                );
            } catch (\Throwable $e) {
                $failed_count++;
                $results[] = array(
                    'post_id' => $post_id,
                    'success' => false,
                    'error'   => $e->getMessage()
                );
            }
        }

        $purge_all = !empty($params['purge_all']) && filter_var($params['purge_all'], FILTER_VALIDATE_BOOLEAN);
        $next_cache_v = false;
        if ($price_table_id > 0) {
            $next_cache_v = $this->apply_table_last_update_time($price_table_id, $timestamp, $requested_cache_v, $purge_all);
        }

        return rest_ensure_response(array(
            'success'                  => ($failed_count === 0),
            'price_table_id'           => $price_table_id,
            'last_update_time'         => $timestamp,
            'last_update_time_updated' => ($price_table_id > 0),
            'cache_version'            => $next_cache_v ?: 1,
            'updated'                  => $updated_count,
            'failed'                   => $failed_count,
            'items'                    => $results
        ));
    }

    /**
     * Handle Direct Update of Table Last Update Time
     */
    public function handle_update_table_time($request) {
        $params = $request->get_json_params();
        $raw_table_id = isset($params['price_table_id']) ? intval($params['price_table_id']) : 0;
        $product_post_ids = isset($params['product_post_ids']) && is_array($params['product_post_ids']) ? array_map('intval', $params['product_post_ids']) : array();

        $price_table_id = $this->resolve_price_table_post_id($raw_table_id, $params, $product_post_ids);

        if ($price_table_id <= 0) {
            return new WP_Error('invalid_table_id', 'جدول قیمت معتبری در وردپرس با این شناسه یا محصولات یافت نشد.', array('status' => 404));
        }

        $timestamp = !empty($params['last_update_time']) ? intval($params['last_update_time']) : time();
        $requested_cache_v = isset($params['cache_version']) ? intval($params['cache_version']) : 0;
        $purge_all = !empty($params['purge_all']) && filter_var($params['purge_all'], FILTER_VALIDATE_BOOLEAN);
        $next_cache_v = $this->apply_table_last_update_time($price_table_id, $timestamp, $requested_cache_v, $purge_all);

        return rest_ensure_response(array(
            'success'          => true,
            'price_table_id'   => $price_table_id,
            'last_update_time' => $timestamp,
            'cache_version'    => $next_cache_v ?: 1,
            'message'          => 'متای last_update_time جدول با موفقیت در وردپرس بروز شد.'
        ));
    }

    /**
     * Handle Single Product Price Update
     */
    public function handle_single_update($request) {
        $params = $request->get_json_params();
        $post_id = isset($params['post_id']) ? intval($params['post_id']) : 0;
        $new_price = isset($params['price']) ? floatval($params['price']) : 0;

        if ($post_id <= 0 || $new_price <= 0) {
            return new WP_Error('invalid_data', 'شناسه محصول یا قیمت نامعتبر است', array('status' => 400));
        }

        $post = get_post($post_id);
        if (!$post || !in_array($post->post_type, array('product', 'product_variation'))) {
            return new WP_Error('not_found', 'محصول یافت نشد', array('status' => 404));
        }

        $old_price = floatval(get_post_meta($post_id, '_price', true));
        $base_price = isset($params['base_price']) ? floatval($params['base_price']) : null;

        $this->update_woocommerce_product_price($post_id, $new_price);
        update_post_meta($post_id, '_price_system_last_sync', current_time('mysql'));

        // Record sent price into charting_price table / plugin for chart history
        $this->record_charting_price($post_id, $new_price, $base_price, 0, time());

        return rest_ensure_response(array(
            'success'   => true,
            'post_id'   => $post_id,
            'old_price' => $old_price,
            'new_price' => $new_price
        ));
    }

    /**
     * Handle Synchronization of Factories / Producers
     */
    public function handle_sync_factories($request) {
        $params = $request->get_json_params();
        $factories = isset($params['factories']) && is_array($params['factories']) ? $params['factories'] : array();

        $results = array();
        $synced_count = 0;

        foreach ($factories as $f) {
            $id = isset($f['id']) ? intval($f['id']) : 0;
            $name = isset($f['name']) ? sanitize_text_field($f['name']) : '';
            $dest_id = isset($f['destination_id']) ? intval($f['destination_id']) : $id;

            if ($id <= 0 || empty($name)) {
                $results[] = array('id' => $id, 'destination_id' => $dest_id, 'name' => $name, 'success' => false, 'error' => 'نام کارخانه یا شناسه خالی است');
                continue;
            }

            // If destination_id corresponds to a taxonomy term (e.g. pa_factory or product_brand)
            if (taxonomy_exists('pa_factory')) {
                $term = term_exists($name, 'pa_factory');
                if (!$term) {
                    $inserted = wp_insert_term($name, 'pa_factory');
                    if (!is_wp_error($inserted)) {
                        $dest_id = $inserted['term_id'];
                    }
                } else {
                    $dest_id = is_array($term) ? $term['term_id'] : intval($term);
                }
            }

            // Save mapping option for persistent lookup
            update_option('price_system_factory_' . $id, array(
                'id' => $id,
                'name' => $name,
                'destination_id' => $dest_id,
                'synced_at' => current_time('mysql')
            ));

            $synced_count++;
            $results[] = array(
                'id' => $id,
                'destination_id' => $dest_id,
                'name' => $name,
                'success' => true
            );
        }

        return rest_ensure_response(array(
            'success' => true,
            'entity'  => 'factories',
            'total'   => count($factories),
            'synced'  => $synced_count,
            'failed'  => count($factories) - $synced_count,
            'message' => "همگام‌سازی {$synced_count} کارخانه با موفقیت در وردپرس ثبت گردید.",
            'items'   => $results
        ));
    }

    /**
     * Handle Synchronization of Price Tables
     */
    public function handle_sync_tables($request) {
        $params = $request->get_json_params();
        $tables = isset($params['tables']) && is_array($params['tables']) ? $params['tables'] : array();

        $results = array();
        $synced_count = 0;

        foreach ($tables as $t) {
            $id = isset($t['id']) ? intval($t['id']) : 0;
            $name = isset($t['name']) ? sanitize_text_field($t['name']) : '';
            $dest_id = isset($t['destination_id']) ? intval($t['destination_id']) : $id;

            if ($id <= 0 || empty($name)) {
                $results[] = array('id' => $id, 'destination_id' => $dest_id, 'name' => $name, 'success' => false, 'error' => 'نام جدول یا شناسه خالی است');
                continue;
            }

            $tbl_time = !empty($t['last_update_time']) ? intval($t['last_update_time']) : time();

            // Save table definition in WordPress options
            update_option('price_system_table_' . $id, array(
                'id' => $id,
                'name' => $name,
                'factory_id' => isset($t['factory_id']) ? intval($t['factory_id']) : 0,
                'destination_id' => $dest_id,
                'default_price_adjustment' => isset($t['default_price_adjustment']) ? floatval($t['default_price_adjustment']) : 0,
                'last_update_time' => $tbl_time,
                'synced_at' => current_time('mysql')
            ));

            // Also persist directly into post meta if post exists in WordPress
            if ($dest_id > 0) {
                update_post_meta($dest_id, 'last_update_time', $tbl_time);
                $cur_v = (int) get_post_meta($dest_id, '_price_table_cache_v', true);
                update_post_meta($dest_id, '_price_table_cache_v', ($cur_v > 0 ? $cur_v + 1 : 1));
            }

            $synced_count++;
            $results[] = array(
                'id' => $id,
                'destination_id' => $dest_id,
                'name' => $name,
                'success' => true
            );
        }

        return rest_ensure_response(array(
            'success' => true,
            'entity'  => 'price_tables',
            'total'   => count($tables),
            'synced'  => $synced_count,
            'failed'  => count($tables) - $synced_count,
            'message' => "همگام‌سازی {$synced_count} جدول قیمت با موفقیت در وردپرس ثبت گردید.",
            'items'   => $results
        ));
    }

    /**
     * Handle Comprehensive Products Sync & Connect
     */
    public function handle_sync_products($request) {
        $params = $request->get_json_params();
        $products = isset($params['products']) && is_array($params['products']) ? $params['products'] : array();

        $results = array();
        $synced_count = 0;

        foreach ($products as $p) {
            $id = isset($p['id']) ? intval($p['id']) : 0;
            $post_id = isset($p['destination_id']) ? intval($p['destination_id']) : (isset($p['post_id']) ? intval($p['post_id']) : 0);
            $name = isset($p['name']) ? sanitize_text_field($p['name']) : '';
            $sku = isset($p['sku']) ? sanitize_text_field($p['sku']) : '';
            $price = isset($p['current_price']) ? floatval($p['current_price']) : 0;

            if ($post_id <= 0) {
                // If post_id is not given, check if a product with this SKU already exists to prevent duplicate insertion
                if (!empty($sku)) {
                    $found_id = wc_get_product_id_by_sku($sku);
                    if ($found_id) {
                        $post_id = $found_id;
                    }
                }
            }

            // Verify or connect post
            if ($post_id > 0) {
                $post = get_post($post_id);
                if ($post) {
                    // Update meta for tight connection
                    update_post_meta($post_id, '_price_system_product_id', $id);
                    update_post_meta($post_id, '_price_system_table_id', isset($p['price_table_id']) ? intval($p['price_table_id']) : 0);
                    update_post_meta($post_id, '_price_system_factory_id', isset($p['factory_id']) ? intval($p['factory_id']) : 0);
                    update_post_meta($post_id, '_price_system_last_sync', current_time('mysql'));

                    if ($price > 0) {
                        $this->update_woocommerce_product_price($post_id, $price);
                    } elseif (function_exists('wc_delete_product_transients')) {
                        wc_delete_product_transients($post_id);
                    }

                    $synced_count++;
                    $results[] = array(
                        'id' => $id,
                        'destination_id' => $post_id,
                        'name' => $name,
                        'success' => true
                    );
                    continue;
                }
            }

            // If product does not exist, record connected virtual destination
            $final_dest_id = $post_id > 0 ? $post_id : $id;
            update_option('price_system_prod_' . $id, array(
                'id' => $id,
                'name' => $name,
                'sku' => $sku,
                'price' => $price,
                'destination_id' => $final_dest_id,
                'synced_at' => current_time('mysql')
            ));

            $synced_count++;
            $results[] = array(
                'id' => $id,
                'destination_id' => $final_dest_id,
                'name' => $name,
                'success' => true
            );
        }

        return rest_ensure_response(array(
            'success' => true,
            'entity'  => 'products',
            'total'   => count($products),
            'synced'  => $synced_count,
            'failed'  => count($products) - $synced_count,
            'message' => "همگام‌سازی و اتصال {$synced_count} محصول با موفقیت انجام شد.",
            'items'   => $results
        ));
    }

    /**
     * Handle Fetch Destination Data (Products, Factories, and Price Tables)
     * Supports full server-side pagination so collectors can stream thousands of products without memory exhaustion.
     * Automatically returns products with active = false as requested by user.
     */
    public function handle_fetch_destination_data($request) {
        $params = $request->get_params();
        $per_page = isset($params['per_page']) ? intval($params['per_page']) : (isset($params['limit']) ? intval($params['limit']) : 250);
        if ($per_page <= 0) $per_page = 250;
        $page = isset($params['page']) ? intval($params['page']) : 1;
        if ($page <= 0) $page = 1;

        // 1. Fetch Factories / Producers from taxonomy 'company' (and fallbacks)
        $factories = array();
        $factory_taxonomies = array('company', 'pa_factory', 'pa_producer', 'pa_karhane', 'pa_brand', 'product_brand');
        $seen_factory_names = array();

        foreach ($factory_taxonomies as $tax) {
            if (taxonomy_exists($tax)) {
                $terms = get_terms(array(
                    'taxonomy'   => $tax,
                    'hide_empty' => false,
                ));
                if (!is_wp_error($terms) && !empty($terms)) {
                    foreach ($terms as $t) {
                        $norm_name = trim($t->name);
                        if (isset($seen_factory_names[$norm_name])) continue;
                        $seen_factory_names[$norm_name] = true;
                        $factories[] = array(
                            'id'             => $t->term_id,
                            'destination_id' => $t->term_id,
                            'name'           => html_entity_decode($t->name, ENT_QUOTES, 'UTF-8'),
                            'slug'           => $t->slug,
                            'count'          => $t->count
                        );
                    }
                }
            }
        }

        // 2. Fetch Categories from 'product_cat'
        $categories = array();
        if (taxonomy_exists('product_cat')) {
            $cat_terms = get_terms(array(
                'taxonomy'   => 'product_cat',
                'hide_empty' => false,
            ));
            if (!is_wp_error($cat_terms) && !empty($cat_terms)) {
                foreach ($cat_terms as $ct) {
                    if ($ct->slug === 'uncategorized' || $ct->name === 'دسته‌بندی نشده') continue;
                    $categories[] = array(
                        'id'             => $ct->term_id,
                        'destination_id' => $ct->term_id,
                        'name'           => html_entity_decode($ct->name, ENT_QUOTES, 'UTF-8'),
                        'slug'           => $ct->slug,
                        'count'          => $ct->count
                    );
                }
            }
        }

        // 3. Fetch Price Tables (from Custom Post Type 'price')
        // Each price table represents a category + factory price list (e.g. میلگرد ذوب آهن)
        $price_tables = array();
        $price_posts = get_posts(array(
            'post_type'      => 'price',
            'post_status'    => array('publish', 'draft', 'pending', 'private'),
            'posts_per_page' => -1,
            'orderby'        => 'ID',
            'order'          => 'ASC'
        ));

        if (!empty($price_posts)) {
            foreach ($price_posts as $pp) {
                $p_company_id = 0;
                $p_company_name = '';
                foreach ($factory_taxonomies as $tax) {
                    if (taxonomy_exists($tax)) {
                        $p_terms = wp_get_post_terms($pp->ID, $tax);
                        if (!empty($p_terms) && !is_wp_error($p_terms)) {
                            $p_company_id = $p_terms[0]->term_id;
                            $p_company_name = html_entity_decode($p_terms[0]->name, ENT_QUOTES, 'UTF-8');
                            break;
                        }
                    }
                }
                if (!$p_company_id) {
                    $p_company_id = intval(get_post_meta($pp->ID, 'company_id', true) ?: get_post_meta($pp->ID, '_company_id', true) ?: get_post_meta($pp->ID, 'factory_id', true));
                }

                $p_cat_id = 0;
                $p_cat_name = '';
                if (taxonomy_exists('product_cat')) {
                    $p_c_terms = wp_get_post_terms($pp->ID, 'product_cat');
                    if (!empty($p_c_terms) && !is_wp_error($p_c_terms)) {
                        $p_cat_id = $p_c_terms[0]->term_id;
                        $p_cat_name = html_entity_decode($p_c_terms[0]->name, ENT_QUOTES, 'UTF-8');
                    }
                }
                if (!$p_cat_id) {
                    $p_cat_id = intval(get_post_meta($pp->ID, 'category_id', true) ?: get_post_meta($pp->ID, '_category_id', true) ?: get_post_meta($pp->ID, 'product_cat_id', true));
                }

                // ACF Mode 1: Manual Products selection (get_field('products'))
                $manual_product_ids = array();
                if (function_exists('get_field')) {
                    $acf_products = get_field('products', $pp->ID);
                    if (!empty($acf_products) && is_array($acf_products)) {
                        foreach ($acf_products as $row) {
                            $prod_item = isset($row['products_product']) ? $row['products_product'] : (is_numeric($row) ? $row : null);
                            if ($prod_item instanceof WP_Post) {
                                $manual_product_ids[] = $prod_item->ID;
                            } elseif (is_numeric($prod_item)) {
                                $manual_product_ids[] = intval($prod_item);
                            }
                        }
                    }
                }

                // ACF Mode 2: Attribute-based filtering (product_by_attr repeater)
                $product_by_attr = array();
                if (function_exists('have_rows') && have_rows('product_by_attr', $pp->ID)) {
                    while (have_rows('product_by_attr', $pp->ID)) {
                        the_row();
                        $attr_tax = get_sub_field('taxonomy');
                        $attr_term = get_sub_field('term');
                        if ($attr_tax && $attr_term) {
                            $product_by_attr[] = array(
                                'taxonomy' => sanitize_text_field($attr_tax),
                                'term'     => sanitize_text_field($attr_term)
                            );
                        }
                    }
                }

                $assignment_mode = !empty($manual_product_ids) ? 'MANUAL' : (!empty($product_by_attr) ? 'ATTRIBUTE' : 'TAXONOMY');

                $price_tables[] = array(
                    'id'                 => $pp->ID,
                    'destination_id'     => $pp->ID,
                    'name'               => html_entity_decode($pp->post_title, ENT_QUOTES, 'UTF-8'),
                    'slug'               => $pp->post_name,
                    'factory_id'         => $p_company_id,
                    'factory_name'       => $p_company_name,
                    'category_id'        => $p_cat_id,
                    'category_name'      => $p_cat_name,
                    'assignment_mode'    => $assignment_mode,
                    'manual_product_ids' => $manual_product_ids,
                    'product_by_attr'    => $product_by_attr,
                    'last_update_time'   => intval(get_post_meta($pp->ID, 'last_update_time', true)),
                    'active'             => false // Price tables strictly default to inactive per user instructions
                );
            }
        }

        // Fallback: If no posts with post_type 'price' exist yet, derive tables from product_cat
        if (empty($price_tables) && !empty($categories)) {
            foreach ($categories as $ct) {
                $price_tables[] = array(
                    'id'                 => $ct['id'],
                    'destination_id'     => $ct['id'],
                    'name'               => $ct['name'],
                    'slug'               => $ct['slug'],
                    'factory_id'         => 0,
                    'factory_name'       => '',
                    'category_id'        => $ct['id'],
                    'category_name'      => $ct['name'],
                    'assignment_mode'    => 'TAXONOMY',
                    'manual_product_ids' => array(),
                    'product_by_attr'    => array(),
                    'active'             => false
                );
            }
        }

        // 4. Query Products Count & Paginated Items
        $count_query = new WP_Query(array(
            'post_type'      => array('product', 'product_variation'),
            'post_status'    => array('publish', 'draft', 'pending'),
            'posts_per_page' => 1,
            'fields'         => 'ids'
        ));
        $total_found = $count_query->found_posts;
        $total_pages = $total_found > 0 ? ceil($total_found / $per_page) : 1;

        $products = array();
        $query_args = array(
            'post_type'      => array('product', 'product_variation'),
            'post_status'    => array('publish', 'draft', 'pending'),
            'posts_per_page' => $per_page,
            'paged'          => $page,
            'orderby'        => 'ID',
            'order'          => 'ASC'
        );

        $posts = get_posts($query_args);
        foreach ($posts as $post) {
            $post_id = $post->ID;
            $sku = get_post_meta($post_id, '_sku', true);
            $reg_price = get_post_meta($post_id, '_regular_price', true);
            $curr_price = get_post_meta($post_id, '_price', true);
            $price = !empty($reg_price) ? floatval($reg_price) : (!empty($curr_price) ? floatval($curr_price) : 0);
            $price_status = intval(get_post_meta($post_id, 'price_status', true));
            $price_diff = floatval(get_post_meta($post_id, 'price_diff', true));

            // Determine factory / company
            $factory_name = '';
            $factory_id = 0;
            foreach ($factory_taxonomies as $tax) {
                if (taxonomy_exists($tax)) {
                    $p_terms = wp_get_post_terms($post_id, $tax);
                    if (!empty($p_terms) && !is_wp_error($p_terms)) {
                        $factory_name = html_entity_decode($p_terms[0]->name, ENT_QUOTES, 'UTF-8');
                        $factory_id = $p_terms[0]->term_id;
                        break;
                    }
                }
            }

            // Determine category
            $cat_names = array();
            $primary_cat_name = '';
            $primary_cat_id = 0;
            if (taxonomy_exists('product_cat')) {
                $c_terms = wp_get_post_terms($post_id, 'product_cat');
                if (!empty($c_terms) && !is_wp_error($c_terms)) {
                    foreach ($c_terms as $ct) {
                        if ($ct->slug === 'uncategorized' || $ct->name === 'دسته‌بندی نشده') continue;
                        $dec_name = html_entity_decode($ct->name, ENT_QUOTES, 'UTF-8');
                        $cat_names[] = $dec_name;
                        if (empty($primary_cat_name)) {
                            $primary_cat_name = $dec_name;
                            $primary_cat_id = $ct->term_id;
                        }
                    }
                }
            }

            // Match price table:
            // Priority 1: Check if product was manually placed in a price table via ACF 'products' field
            $matched_table_id = 0;
            $matched_table_name = '';
            $product_assignment_mode = 'TAXONOMY';

            foreach ($price_tables as $pt) {
                if (!empty($pt['manual_product_ids']) && in_array($post_id, $pt['manual_product_ids'])) {
                    $matched_table_id = $pt['id'];
                    $matched_table_name = $pt['name'];
                    $product_assignment_mode = 'MANUAL';
                    break;
                }
            }

            // Priority 2: Fallback to matching by Category & Factory (company)
            if (!$matched_table_id && $primary_cat_id && $factory_id) {
                foreach ($price_tables as $pt) {
                    if ($pt['category_id'] === $primary_cat_id && $pt['factory_id'] === $factory_id) {
                        $matched_table_id = $pt['id'];
                        $matched_table_name = $pt['name'];
                        break;
                    }
                }
            }

            // Priority 3: Fallback to matching by Category only
            if (!$matched_table_id && $primary_cat_id) {
                foreach ($price_tables as $pt) {
                    if ($pt['category_id'] === $primary_cat_id) {
                        $matched_table_id = $pt['id'];
                        $matched_table_name = $pt['name'];
                        break;
                    }
                }
            }

            $products[] = array(
                'post_id'          => $post_id,
                'name'             => html_entity_decode($post->post_title, ENT_QUOTES, 'UTF-8'),
                'sku'              => $sku ? $sku : '',
                'current_price'    => $price,
                'price_status'     => $price_status,
                'price_diff'       => $price_diff,
                'assignment_mode'  => $product_assignment_mode,
                'factory_name'     => $factory_name,
                'factory_id'       => $factory_id,
                'category_name'    => $primary_cat_name,
                'category_id'      => $primary_cat_id,
                'price_table_name' => $matched_table_name,
                'price_table_id'   => $matched_table_id,
                'categories'       => $cat_names,
                'stock_status'     => get_post_meta($post_id, '_stock_status', true) ?: 'instock',
                'active'           => true // Products default to ACTIVE as explicitly requested by user
            );
        }

        $has_more = $page < $total_pages && count($products) > 0;

        return rest_ensure_response(array(
            'success'          => true,
            'page'             => $page,
            'per_page'         => $per_page,
            'total_products'   => $total_found,
            'total_pages'      => $total_pages,
            'has_more'         => $has_more,
            'total_factories'  => count($factories),
            'total_categories' => count($categories),
            'total_tables'     => count($price_tables),
            'factories'        => $factories,
            'categories'       => $categories,
            'price_tables'     => $price_tables,
            'products'         => $products,
            'message'          => "صفحه {$page} از {$total_pages} استخراج شد (" . count($products) . " محصول)."
        ));
    }

    /**
     * Handle Fetch Factories Only
     */
    public function handle_fetch_factories($request) {
        $factories = array();
        if (taxonomy_exists('pa_factory')) {
            $terms = get_terms(array('taxonomy' => 'pa_factory', 'hide_empty' => false));
            if (!is_wp_error($terms) && !empty($terms)) {
                foreach ($terms as $t) {
                    $factories[] = array('id' => $t->term_id, 'name' => $t->name, 'slug' => $t->slug, 'count' => $t->count);
                }
            }
        }
        return rest_ensure_response(array(
            'success'   => true,
            'factories' => $factories,
            'total'     => count($factories)
        ));
    }

    /**
     * Record sent price into charting_price table / plugin so it appears in price history charts.
     * Protected with \Throwable catch (PHP 8+) so plugin class/hook mismatches never crash bulk updates.
     */
    public function record_charting_price($post_id, $price, $base_price = null, $price_table_id = 0, $timestamp = null) {
        global $wpdb;

        if ($post_id <= 0 || $price <= 0) {
            return false;
        }

        try {
            $timestamp = !empty($timestamp) ? intval($timestamp) : time();
            $mysql_now = date('Y-m-d H:i:s', $timestamp);
            $time_only = date('H:i:s', $timestamp);

            // Fallback for base price (price without tax)
            if ($base_price === null || $base_price <= 0) {
                $base_price = round($price / 1.1);
            }

            // 1. Resolve existing charting_price table(s) and their columns ONCE per PHP request
            static $resolved_tables = null;

            if ($resolved_tables === null) {
                $resolved_tables = array();
                $candidate_tables = array(
                    $wpdb->prefix . 'charting_price',
                    'charting_price',
                    $wpdb->prefix . 'charting_prices',
                    'charting_prices',
                    $wpdb->prefix . 'price_chart',
                    'price_chart'
                );

                foreach (array_unique($candidate_tables) as $tbl) {
                    $tbl_escaped = esc_sql($tbl);
                    $check = $wpdb->get_var("SHOW TABLES LIKE '{$tbl_escaped}'");
                    if ($check === $tbl) {
                        $cols = $wpdb->get_col("DESC `{$tbl_escaped}`");
                        if (!empty($cols)) {
                            $resolved_tables[$tbl] = $cols;
                        }
                    }
                }
            }

            $inserted = false;

            foreach ($resolved_tables as $tbl => $cols) {
                if (!empty($cols)) {
                        $data = array();
                        $format = array();

                        if (in_array('product_id', $cols)) {
                            $data['product_id'] = $post_id;
                            $format[] = '%d';
                        } elseif (in_array('post_id', $cols)) {
                            $data['post_id'] = $post_id;
                            $format[] = '%d';
                        } elseif (in_array('prod_id', $cols)) {
                            $data['prod_id'] = $post_id;
                            $format[] = '%d';
                        }

                        if (in_array('price', $cols)) {
                            $data['price'] = $price;
                            $format[] = '%f';
                        } elseif (in_array('current_price', $cols)) {
                            $data['current_price'] = $price;
                            $format[] = '%f';
                        }

                        if (in_array('price_no_tax', $cols)) {
                            $data['price_no_tax'] = $base_price;
                            $format[] = '%f';
                        }
                        if (in_array('base_price', $cols)) {
                            $data['base_price'] = $base_price;
                            $format[] = '%f';
                        }
                        if (in_array('tax_price', $cols)) {
                            $data['tax_price'] = $price;
                            $format[] = '%f';
                        }
                        if (in_array('price_with_tax', $cols)) {
                            $data['price_with_tax'] = $price;
                            $format[] = '%f';
                        }

                        if (in_array('created_at', $cols)) {
                            $data['created_at'] = $mysql_now;
                            $format[] = '%s';
                        }
                        if (in_array('date', $cols)) {
                            $data['date'] = $mysql_now;
                            $format[] = '%s';
                        }
                        if (in_array('updated_at', $cols)) {
                            $data['updated_at'] = $mysql_now;
                            $format[] = '%s';
                        }
                        if (in_array('date_time', $cols)) {
                            $data['date_time'] = $mysql_now;
                            $format[] = '%s';
                        }
                        if (in_array('time', $cols)) {
                            $data['time'] = $time_only;
                            $format[] = '%s';
                        }
                        if (in_array('timestamp', $cols)) {
                            $data['timestamp'] = $timestamp;
                            $format[] = '%d';
                        }

                        if (in_array('price_table_id', $cols) && $price_table_id > 0) {
                            $data['price_table_id'] = $price_table_id;
                            $format[] = '%d';
                        } elseif (in_array('table_id', $cols) && $price_table_id > 0) {
                            $data['table_id'] = $price_table_id;
                            $format[] = '%d';
                        }

                        if (in_array('jdate', $cols) && function_exists('jdate')) {
                            $data['jdate'] = jdate('Y-m-d H:i:s', $timestamp);
                            $format[] = '%s';
                        }

                        if (!empty($data)) {
                            $res_ins = $wpdb->insert($tbl, $data, $format);
                            if ($res_ins !== false) {
                                $inserted = true;
                            }
                        }
                }
            }

            // 2. Only attempt Charting_price plugin class invocation if DB table insert didn't already handle it,
            // and inspect constructor parameter count via ReflectionClass so PHP 8 ArgumentCountError cannot occur.
            if (!$inserted && class_exists('Charting_price_Admin')) {
                try {
                    $ref = new \ReflectionClass('Charting_price_Admin');
                    $ctor = $ref->getConstructor();
                    $req_params = $ctor ? $ctor->getNumberOfRequiredParameters() : 0;
                    $admin = null;
                    if ($req_params === 0) {
                        $admin = $ref->newInstance();
                    } elseif ($req_params === 2) {
                        $admin = $ref->newInstance('charting-price', '1.0.0');
                    }
                    if ($admin) {
                        $methods = array('record_price', 'save_price', 'add_price', 'insert_price', 'update_price', 'save_product_price');
                        foreach ($methods as $m) {
                            if (method_exists($admin, $m)) {
                                @call_user_func(array($admin, $m), $post_id, $price);
                                break;
                            }
                        }
                    }
                } catch (\Throwable $e) {
                    // Safely ignored
                }
            }

            // 3. Post meta tracking for charting_price
            $chart_meta = get_post_meta($post_id, 'charting_price', true);
            if (is_array($chart_meta)) {
                $chart_meta[] = array(
                    'price'      => $price,
                    'base_price' => $base_price,
                    'date'       => $mysql_now,
                    'timestamp'  => $timestamp
                );
                update_post_meta($post_id, 'charting_price', $chart_meta);
            }
            update_post_meta($post_id, '_last_charting_price', $price);
            update_post_meta($post_id, '_last_charting_price_time', $timestamp);

            // 4. Fire action hooks safely
            try {
                do_action('charting_price_after_insert', $post_id, $price, $price_table_id);
                do_action('charting_price_record', $post_id, $price);
            } catch (\Throwable $e) {
                // Non-fatal hook error
            }
        } catch (\Throwable $e) {
            return false;
        }

        return true;
    }

    /**
     * Add admin settings page
     */
    public function add_admin_menu() {
        add_options_page(
            'تنظیمات همگام‌ساز قیمت',
            'همگام‌ساز قیمت',
            'manage_options',
            'price-system-sync',
            array($this, 'render_admin_page')
        );
    }

    public function register_settings() {
        register_setting('price_system_settings_group', 'price_system_api_token');
    }

    public function render_admin_page() {
        ?>
        <div class="wrap" dir="rtl">
            <h1>تنظیمات افزونه همگام‌ساز قیمت سیستم جمع‌آوری</h1>
            <form method="post" action="options.php">
                <?php settings_fields('price_system_settings_group'); ?>
                <?php do_settings_sections('price_system_settings_group'); ?>
                <table class="form-table">
                    <tr valign="top">
                        <th scope="row">توکن امنیتی API (Secret Token):</th>
                        <td>
                            <input type="text" name="price_system_api_token" value="<?php echo esc_attr(get_option('price_system_api_token')); ?>" style="width: 400px;" />
                            <p class="description">این توکن باید با توکن تعریف شده در سیستم جمع‌آوری قیمت یکسان باشد.</p>
                        </td>
                    </tr>
                </table>
                <?php submit_button('ذخیره تغییرات'); ?>
            </form>
        </div>
        <?php
    }
}

new PriceSystemSyncPlugin();
