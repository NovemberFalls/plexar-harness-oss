/** Plexar occupants for the browser-brand slots: sidebar mark and name, blank-session mark and headline. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { PlexarBrandMark, PlexarBrandName, PlexarHeroHeadline, PlexarHeroMark } from './Brand.tsx'

/** Required service: the UI slot registry. */
export const inject = ['slots']

/**
 * Fill the sidebar brand slots as one declaration-aware registration set.
 * @param ctx - Client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark' }, PlexarBrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name' }, PlexarBrandName)
    }))
  ctx.slots.inject('conversation.hero.brand.mark', () =>
    ctx.slots.inject('conversation.hero.brand.headline', function* () {
      yield ctx.slots.register({ name: 'conversation.hero.brand.mark' }, PlexarHeroMark)
      yield ctx.slots.register({ name: 'conversation.hero.brand.headline' }, PlexarHeroHeadline)
    }))
}
