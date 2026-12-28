import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Stockage des jetons de l'authentification mobile (contrat S1 : /app/auth/connexion, /refresh, /deconnexion, /moi).
 *
 * - iOS / Android : jeton d'accès et jeton de renouvellement dans expo-secure-store (trousseau iOS, Keystore Android),
 *   accessibles seulement appareil déverrouillé et jamais sauvegardés vers un autre appareil
 *   (WHEN_UNLOCKED_THIS_DEVICE_ONLY), plus une copie en mémoire pour les appels synchrones de api.ts.
 * - Web : mémoire SEULEMENT (jamais localStorage, sessionStorage, IndexedDB ni cookie lisible) : un rechargement de la
 *   page déconnecte, c'est voulu (une faille XSS ne peut pas lire un jeton persistant).
 *
 * Aucun jeton n'est jamais journalisé, renvoyé dans un message d'erreur ni écrit ailleurs. Les écritures sont mises en
 * file (une seule à la fois) : une déconnexion lancée pendant un enregistrement passe toujours en dernier.
 */
export type TokenPair = { accessToken: string; refreshToken: string | null };

/** Forme acceptée d'un jeton (opaque, base64url / hexadécimal / JWT) : 16 à 4096 caractères sûrs. */
const TOKEN_RE = /^[A-Za-z0-9\-._~+/=]{16,4096}$/;
export const isValidToken = (t: unknown): t is string => typeof t === 'string' && TOKEN_RE.test(t);

const KEY_ACCESS = 'cuisine.auth.access';
const KEY_REFRESH = 'cuisine.auth.refresh';
const SECURE_OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Persistance native possible (le web reste en mémoire seule). */
const persistent = (): boolean => Platform.OS === 'ios' || Platform.OS === 'android';

let access: string | null = null;
let refresh: string | null = null;
let queue: Promise<void> = Promise.resolve();

/** File des écritures : chaque opération attend la précédente, une erreur n'interrompt pas la file. */
function enqueue(op: () => Promise<void>): Promise<void> {
  const next = queue.then(op, op);
  queue = next.catch(() => undefined);
  return next;
}

async function secureDelete(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_ACCESS, SECURE_OPTS).catch(() => undefined),
    SecureStore.deleteItemAsync(KEY_REFRESH, SECURE_OPTS).catch(() => undefined),
  ]);
}

export const tokenStorage = {
  /** Jeton d'accès courant (mémoire), lu à chaque requête par api.ts. */
  getAccessToken: (): string | null => access,
  /** Jeton de renouvellement courant (mémoire). */
  getRefreshToken: (): string | null => refresh,
  /** Vrai sur iOS / Android (jetons conservés entre deux lancements). */
  isPersistent: persistent,

  /**
   * Démarrage : recharge la paire depuis le stockage sécurisé (natif). Un contenu illisible ou mal formé est effacé.
   * Sur le web, renvoie simplement la paire en mémoire (nulle après un rechargement).
   */
  async load(): Promise<TokenPair | null> {
    if (persistent() && access === null) {
      try {
        const [a, r] = await Promise.all([SecureStore.getItemAsync(KEY_ACCESS, SECURE_OPTS), SecureStore.getItemAsync(KEY_REFRESH, SECURE_OPTS)]);
        if (isValidToken(a)) {
          access = a;
          refresh = isValidToken(r) ? r : null;
        } else if (a !== null || r !== null) {
          await enqueue(secureDelete);
        }
      } catch {
        access = null;
        refresh = null;
      }
    }
    return access ? { accessToken: access, refreshToken: refresh } : null;
  },

  /** Enregistre une nouvelle paire (connexion ou renouvellement). Une paire invalide purge tout. */
  save(pair: TokenPair): Promise<void> {
    if (!isValidToken(pair.accessToken) || (pair.refreshToken !== null && !isValidToken(pair.refreshToken))) return tokenStorage.clear();
    access = pair.accessToken;
    refresh = pair.refreshToken;
    if (!persistent()) return Promise.resolve();
    const a = pair.accessToken;
    const r = pair.refreshToken;
    return enqueue(async () => {
      await SecureStore.setItemAsync(KEY_ACCESS, a, SECURE_OPTS);
      if (r) await SecureStore.setItemAsync(KEY_REFRESH, r, SECURE_OPTS);
      else await SecureStore.deleteItemAsync(KEY_REFRESH, SECURE_OPTS).catch(() => undefined);
    });
  },

  /** Purge totale (déconnexion, 401 définitif, échec du renouvellement) : mémoire puis stockage sécurisé. */
  clear(): Promise<void> {
    access = null;
    refresh = null;
    if (!persistent()) return Promise.resolve();
    return enqueue(secureDelete);
  },
};
