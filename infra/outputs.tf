# Public: copy it into vars.TURNSTILE_SITE_KEY of wrangler.jsonc.
output "turnstile_site_key" {
  description = "Sitekey of the /anotate Turnstile widget"
  value       = cloudflare_turnstile_widget.anotate.sitekey
}

# Secret: pipe it into `wrangler secret put TURNSTILE_SECRET_KEY`, never
# print it (see README, "Turnstile y secrets de /anotate").
output "turnstile_secret_key" {
  description = "Secret of the /anotate Turnstile widget"
  value       = cloudflare_turnstile_widget.anotate.secret
  sensitive   = true
}
