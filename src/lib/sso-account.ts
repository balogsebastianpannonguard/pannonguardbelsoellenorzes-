/**
 * A bemutató-elosztó közös fiókja ebben az alrendszerben. Külön fájlban, függőségek nélkül,
 * hogy bárhonnan importálható legyen.
 */
export const SSO_APP = "belsoellenorzes";
export const SSO_EMAIL = "bemutato.eloszto@pannonguard.invalid";
export const SSO_NAME = "Komplex Bemutató";
export const SSO_INVITER = "Bemutató-elosztó";

/** Az átléptetés csak ott él, ahol a bemutató-elosztó nyilvános kulcsa be van állítva. */
export const ssoEnabled = () => Boolean(process.env.BEMUTATO_SSO_PUBLIC_KEY);
