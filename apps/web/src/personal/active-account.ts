// Read the restoration hint without loading the signer adapters for visitors.
export const activeAccountKey = 'nw.sigport:active-account:v1'

export function activeAccountId() {
  try {
    return localStorage.getItem(activeAccountKey)
  } catch {
    return null
  }
}
