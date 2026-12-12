data "cloudflare_zone" "club_vanta" {
  filter = {
    account_id = var.cloudflare_account_id
    name       = var.cloudflare_domain
  }
}

# The Worker itself: only the name. The code, bindings, vars and compatibility
# settings come from wrangler.jsonc and are deployed with `wrangler deploy`
# (see .github/workflows/deploy.yml), so OpenTofu must not manage them.
resource "cloudflare_worker" "site" {
  account_id = var.cloudflare_account_id
  name       = "club-vanta-com"

  # Mirror wrangler.jsonc (observability.enabled = true, workers_dev = false,
  # preview_urls = true) so that `wrangler deploy` and OpenTofu agree. Previews
  # (one per pull request, see .github/workflows/preview.yml) live on
  # workers.dev, which adds X-Robots-Tag: noindex; production stays only on
  # the custom domains.
  observability = {
    enabled = true
  }
  subdomain = {
    enabled          = false
    previews_enabled = true
  }

  # Every `wrangler deploy` adds the tag "cf:service=club-vanta-com". Without
  # this, each deploy leaves a diff that OpenTofu would try to remove.
  lifecycle {
    ignore_changes = [tags]
  }
}

# `service` takes the Worker name, which must match `name` in wrangler.jsonc.
resource "cloudflare_workers_custom_domain" "apex" {
  account_id = var.cloudflare_account_id
  zone_id    = data.cloudflare_zone.club_vanta.id
  hostname   = var.cloudflare_domain
  service    = cloudflare_worker.site.name
}

resource "cloudflare_workers_custom_domain" "www" {
  account_id = var.cloudflare_account_id
  zone_id    = data.cloudflare_zone.club_vanta.id
  hostname   = "www.${var.cloudflare_domain}"
  service    = cloudflare_worker.site.name
}

# SSL mode of the whole zone. It lived in the alter-tracker-backend repo's
# AWS root until AWS was decommissioned (2026-11-29); it moved here because it
# applies to every hostname in the zone. "flexible" only matters for proxied
# origins reached over plain HTTP: the site is a Worker and the API goes
# through a Cloudflare Tunnel, so neither depends on it today.
resource "cloudflare_zone_setting" "ssl" {
  zone_id    = data.cloudflare_zone.club_vanta.id
  setting_id = "ssl"
  value      = "flexible"
}

# Turnstile for the /anotate form. The sitekey is public and goes in
# wrangler.jsonc; the secret is loaded as a Worker secret (see README). In
# provider v5 the mode is spelled with a hyphen ("non-interactive"), region
# cannot change after creation, and sitekey and secret are read only.
resource "cloudflare_turnstile_widget" "anotate" {
  account_id = var.cloudflare_account_id
  name       = "club-vanta.com /anotate"
  domains    = [var.cloudflare_domain, "www.${var.cloudflare_domain}"]
  mode       = "managed"
  region     = "world"
}
