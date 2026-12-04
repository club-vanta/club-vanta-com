/**
 * The Club Vanta playlist on Spotify, shown at /musica.
 *
 * Stand-in: the club has no playlist yet, so this is Spotify's "Today's Top
 * Hits", only to see the page with a real player. The pull request that adds
 * /musica stays a draft until this is the club's own playlist ID.
 */
export const PLAYLIST_ID = "37i9dQZF1DXcBWIGoYBM5M";

export const playlistUrl = `https://open.spotify.com/playlist/${PLAYLIST_ID}`;

/** Spotify's embed player, dark theme to sit on the site's ink background. */
export const playlistEmbedUrl = `https://open.spotify.com/embed/playlist/${PLAYLIST_ID}?utm_source=generator&theme=0`;
