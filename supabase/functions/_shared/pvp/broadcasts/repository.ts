import { sql } from 'kysely'
import type { Executor } from '../../db/client.ts'
import type { Database } from '../../db/database.types.ts'
import type { SendableChannel } from '../../contracts/broadcasts.ts'

export type ArenaMessage =
  Database['app']['Tables']['pvp_broadcast_messages']['Row']
export const arenaBroadcastRepository = {
  byId(db: Executor, id: string) {
    return db
      .selectFrom('app.pvp_broadcast_messages')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
  },
  active(
    db: Executor,
    tournamentId: string,
    userId: string,
    channel: SendableChannel,
  ) {
    return db
      .selectFrom('app.pvp_broadcast_messages')
      .selectAll()
      .where('tournament_id', '=', tournamentId)
      .where('user_id', '=', userId)
      .where('channel', '=', channel)
      .executeTakeFirst()
  },
  async replace(tx: Executor, row: ArenaMessage) {
    const previous = await this.active(
      tx,
      row.tournament_id,
      row.user_id,
      row.channel as SendableChannel,
    )
    if (previous) {
      await tx
        .deleteFrom('app.pvp_broadcast_messages')
        .where('id', '=', previous.id)
        .execute()
    }
    await tx.insertInto('app.pvp_broadcast_messages').values(row).execute()
    return previous
  },
  async decisionChanged(
    tx: Executor,
    tournamentId: string,
    userId: string,
    choosing = false,
  ) {
    await tx
      .updateTable('app.pvp_broadcast_messages')
      .set({ revision: sql`revision + 1`, decided: true, choosing })
      .where('tournament_id', '=', tournamentId)
      .where('user_id', '=', userId)
      .execute()
  },
  registered(db: Executor, tournamentId: string) {
    return db
      .selectFrom('app.pvp_registrations')
      .select('profile_id')
      .where('tournament_id', '=', tournamentId)
      .execute()
  },
}
