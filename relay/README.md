# AUIN website activation

The device makes outbound HTTPS requests to the Vercel site. The activation code expires after 15 minutes and can only be redeemed once. Sign-in is handled by Supabase Auth. Each signed-in account can list, enable, disable, and chat with its own devices. Device registration never opens a port on the installed PC.

Connect the Supabase project to Vercel. The production build applies docs/device-schema.sql using the injected Postgres URL. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in the Vercel production environment. Keep the service-role key server-side. Set the Supabase Site URL to https://www.skinteractive.online and configure email confirmation before opening registrations. Configure a scheduled database cleanup for expired jobs and pending device records before opening registrations to the public. Apply Vercel rate limits to the device API and monitor hosting quotas.

The relay temporarily sees and stores prompts and replies to perform routing. Inference runs on the paired device. The device can execute only model chat requests. A working production database is required for activation to appear in Settings.
