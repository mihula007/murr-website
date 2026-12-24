// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { releasePlan } from '../scripts/release-plan.ts'

describe('release plan', () => {
  it('publishes only the site for client changes', () => {
    expect(releasePlan(['src/app/navigation.ts', 'docs/a.md'])).toEqual({
      migrations: false,
      api: false,
      templates: false,
      manual: [],
    })
  })

  it('selects each backend part by its folder', () => {
    expect(releasePlan(['supabase/migrations/1_a.sql']).migrations).toBe(true)
    expect(releasePlan(['supabase/functions/api/index.ts']).api).toBe(true)
    expect(releasePlan(['supabase/templates/recovery.html']).templates).toBe(
      true,
    )
  })

  it('redeploys the function when the shared catalogs change', () => {
    expect(releasePlan(['shared/forge/catalogs.ts']).api).toBe(true)
  })

  it('asks for a manual check of settings', () => {
    expect(
      releasePlan(['supabase/config.toml', '.env.example']).manual,
    ).toEqual(['.env.example', 'supabase/config.toml'])
  })
})
