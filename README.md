# Latin DJ Library
Salsa and bachata library: Spotify playlists with Serato BPM, notes, genre and country of origin.

Static site, no build step. Personal, non-commercial use.

1. Run `supabase/schema.sql` in a Supabase project.
2. Create a Spotify app; set its redirect URI to the site's exact address, with the trailing slash.
3. Fill in `config.js` (public values only).
4. Serve with GitHub Pages from the main branch.
5. In Supabase, set the Auth Site URL to the same address. After your first sign-in, turn off new sign-ups.
