-- Removes the expiry-date tracking feature and its push-notification
-- backend entirely (per user request - no "use soon" alerts anywhere).
alter table inventory_batches drop column if exists expiry_date;
drop table if exists push_subscriptions;
