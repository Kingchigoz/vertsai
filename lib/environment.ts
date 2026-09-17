/**
 * Which Vertsai this process is, and which database it is therefore allowed to touch.
 *
 * ─── Why this exists ───────────────────────────────────────────────────────────────
 *
 * A localhost session once wrote a record into the production database and took the live
 * site down. Nothing was misconfigured and nobody was careless: the credentials were valid,
 * the code was correct, and the environment simply had no opinion about which Firebase
 * project it was supposed to be talking to. Every process read three variables and
 * connected to whatever they named.
 *
 * The primary fix for that is a separate development project, and that exists now. This is
 * the second layer: a declared environment that has to agree with the project actually
 * configured, so a mismatch fails at the first request rather than silently succeeding for
 * three weeks.
 *
 * ─── Why it fails closed ───────────────────────────────────────────────────────────
 *
 * An unset VERTSAI_ENV is refused rather than defaulted. A default would have to be either
 * `production` — which makes a forgotten variable point a laptop at live trader data, the
 * exact failure this prevents — or `development`, which makes a forgotten variable in
 * production point the live site at an empty database. Both are worse than a startup error
 * naming the variable to set.
 *
 * ─── What it is not ────────────────────────────────────────────────────────────────
 *
 * It is not a security control. Anyone holding a production service-account key can reach
 * production whatever this says, and the override below exists precisely so deliberate
 * operations remain possible. It guards against accident, not intent, and the isolation
 * that guards against intent is the separate project.
 */

/**
 * The project that holds real traders' records.
 *
 * Written here rather than read from configuration on purpose: the point of this module is
 * to catch a configuration that is wrong, and a check that reads its own expectation from
 * the thing it is checking cannot do that.
 */
export const PRODUCTION_PROJECT_ID = "vertsai";

export const VERTSAI_ENVIRONMENTS = ["development", "preview", "production"] as const;
export type VertsaiEnvironment = (typeof VERTSAI_ENVIRONMENTS)[number];

export function isVertsaiEnvironment(value: unknown): value is VertsaiEnvironment {
  return typeof value === "string" && (VERTSAI_ENVIRONMENTS as readonly string[]).includes(value);
}

export interface EnvironmentClaim {
  /** What this process says it is. */
  declared: unknown;
  /** The project Firebase Admin would connect to. */
  adminProjectId?: unknown;
  /** The project the browser SDK would connect to. */
  clientProjectId?: unknown;
  /** Set only for a deliberate operation against production from outside it. */
  allowProduction?: unknown;
}

/**
 * Why a configuration is refused, or null where there is nothing wrong with it.
 *
 * Returns a reason rather than throwing so the same rules can be asserted in a test
 * without catching, and so the caller decides how loudly to fail. Every message names the
 * variable to change and never a value — a credential must not reach a log by way of an
 * error message.
 */
export function environmentRefusal(claim: EnvironmentClaim): string | null {
  const { declared, adminProjectId, clientProjectId, allowProduction } = claim;

  if (declared === undefined || declared === null || declared === "") {
    return (
      "VERTSAI_ENV is not set. Set it to one of: " +
      `${VERTSAI_ENVIRONMENTS.join(", ")}. It has no default on purpose — a wrong guess ` +
      "would either point a laptop at live trader data or point the live site at an empty one."
    );
  }

  if (!isVertsaiEnvironment(declared)) {
    return `VERTSAI_ENV is not one of: ${VERTSAI_ENVIRONMENTS.join(", ")}.`;
  }

  /*
   * The mixed-credential case, and the reason the server checks both.
   *
   * A browser signing in to one project while the server verifies against another is the
   * worst shape this can take: sign-in appears to work, the session cookie is minted by a
   * project that has never heard of that user, and verification fails in a way that looks
   * like an auth bug rather than a configuration one.
   */
  const named = { admin: namedProject(adminProjectId), client: namedProject(clientProjectId) };
  if (named.admin !== null && named.client !== null && named.admin !== named.client) {
    return (
      "FIREBASE_PROJECT_ID and NEXT_PUBLIC_FIREBASE_PROJECT_ID name different Firebase " +
      "projects. The browser would sign in to one and the server would verify against the " +
      "other. Point both at the same project."
    );
  }

  /*
   * A configuration that names no project is refused rather than waved through.
   *
   * It would otherwise be the one way past this check: a caller that passed nothing, or
   * an empty string from an unset variable, would satisfy every rule below by having
   * nothing for them to disagree with. The first version of this module did exactly that,
   * which is the shape every fail-open hole takes — the absence of a value read as the
   * absence of a problem.
   */
  const project = namedProject(adminProjectId) ?? namedProject(clientProjectId);

  if (project === null) {
    return (
      "No Firebase project is named. Set FIREBASE_PROJECT_ID on the server, or " +
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID in the browser, before connecting."
    );
  }

  if (declared === "production" && project !== PRODUCTION_PROJECT_ID) {
    return (
      `VERTSAI_ENV is "production" but Firebase is configured for "${project}". ` +
      "Production must run against the production project."
    );
  }

  if (declared !== "production" && project === PRODUCTION_PROJECT_ID) {
    if (allowProduction === "1" || allowProduction === true) return null;
    return (
      `VERTSAI_ENV is "${declared}" but Firebase is configured for the production project. ` +
      "Point this environment at the development project, or set VERTSAI_ALLOW_PRODUCTION=1 " +
      "if you genuinely mean to operate on production from here."
    );
  }

  return null;
}

/** A project id, or null where there is not one that could name a project. */
function namedProject(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** The same rules, as the thing a process does at startup. */
export function assertEnvironment(claim: EnvironmentClaim): void {
  const refusal = environmentRefusal(claim);
  if (refusal) throw new Error(refusal);
}
