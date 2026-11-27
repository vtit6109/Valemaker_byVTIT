export type AccountUser = Readonly<{ id: string; username: string; email: string | null }>;
export type AccountState = Readonly<
  { mode: 'guest'; user: null } | { mode: 'account'; user: AccountUser }
>;
export type AccountAction = { type: 'guest' | 'logout' } | { type: 'login'; user: AccountUser };

export function createAccountState(): AccountState {
  return { mode: 'guest', user: null };
}

/** Account selection only; storage and session cookies belong to their own layers. */
export function transitionAccount(state: AccountState, action: AccountAction): AccountState {
  switch (action.type) {
    case 'guest':
    case 'logout': return createAccountState();
    case 'login': return {
      mode: 'account',
      user: { id: action.user.id, username: action.user.username, email: action.user.email },
    };
    default: return state;
  }
}
