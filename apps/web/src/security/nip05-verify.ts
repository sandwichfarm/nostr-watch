import { fetchRemote } from './remote-fetch'
import { resolveNip05, type VerifyNip05Options } from './nip05-resolve.ts'

export type { VerifyNip05Options }

export const verifyNip05 = async (
  pubkey: string,
  identifier: string,
  options: VerifyNip05Options = {},
): Promise<boolean> => (await resolveNip05(identifier, options)) === pubkey

export const verifyNip05Isolated = (
  pubkey: string,
  identifier: string,
  options: Omit<VerifyNip05Options, 'fetchImpl'> = {},
): Promise<boolean> => verifyNip05(pubkey, identifier, { ...options, fetchImpl: fetchRemote })
