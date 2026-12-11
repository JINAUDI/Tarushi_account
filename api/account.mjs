import { randomBytes, createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, EncryptJWT, jwtDecrypt } from "jose";

const store = "https://tarushi.co.in";
const origin = "https://my.tarushi.co.in";
const page = store + "/pages/my-account";
const callback = origin + "/account/authorize";
const client = "ee777cd5-1650-4140-a5fc-fa74996e6a44";
const issuer = "https://shopify.com/authentication/78975041709";
const random = () => randomBytes(32).toString("base64url");
const hash = (value) => createHash("sha256").update(value).digest();
let metadata;
async function discover() {
  if (metadata?.until > Date.now()) return metadata;
  const [oidc, api] = await Promise.all(
    ["openid-configuration", "customer-account-api"].map(async (name) => {
      const response = await fetch(store + "/.well-known/" + name, {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error("Discovery failed");
      return response.json();
    }),
  );
  if (
    oidc.issuer !== issuer ||
    !api.graphql_api.startsWith("https://shopify.com/78975041709/")
  )
    throw Error("Unexpected store");
  metadata = {
    ...oidc,
    api: api.graphql_api,
    keys: createRemoteJWKSet(new URL(oidc.jwks_uri)),
    until: Date.now() + 3600000,
  };
  return metadata;
}

const operations = {
  profile: `query {customer {firstName lastName emailAddress {emailAddress}}}`,
  save: `mutation($first:String!, $last:String!) {
    result:customerUpdate(input:{firstName:$first,lastName:$last}) {userErrors {message}}
  }`,
  addresses: `query($after:String) {customer {defaultAddress {id} addresses(first:20,after:$after) {
    nodes {id firstName lastName company address1 address2 city zip zoneCode countryCode phoneNumber}
    pageInfo {hasNextPage endCursor}
  }}}`,
  create: `mutation($address:CustomerAddressInput!, $primary:Boolean) {
    result:customerAddressCreate(address:$address,defaultAddress:$primary) {userErrors {message}}
  }`,
  edit: `mutation($id:ID!, $address:CustomerAddressInput!, $primary:Boolean) {
    result:customerAddressUpdate(addressId:$id,address:$address,defaultAddress:$primary) {userErrors {message}}
  }`,
  remove: `mutation($id:ID!) {result:customerAddressDelete(addressId:$id) {userErrors {message}}}`,
  orders: `query($after:String) {customer {orders(first:10,after:$after,sortKey:PROCESSED_AT,reverse:true) {
    nodes {name processedAt financialStatus fulfillmentStatus totalPrice {amount currencyCode} statusPageUrl
      lineItems(first:20) {nodes {title quantity} pageInfo {hasNextPage}}}
    pageInfo {hasNextPage endCursor}
  }}}`,
};

async function exchange(config, params) {
  const response = await fetch(config.token_endpoint, {
    method: "POST",
    headers: { Origin: origin, "User-Agent": "TarushiAccount/1.0" },
    body: new URLSearchParams({ client_id: client, ...params }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const token = await response.json();
  if (!token.access_token || !token.expires_in) return null;
  return token;
}

export default async function account(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Origin");
  const url = new URL(req.url, origin);
  const action =
    req.query?.action ||
    url.searchParams.get("action") ||
    url.pathname.split("/").pop();
  const redirect = (target) => {
    res.writeHead(303, { Location: target });
    res.end();
  };
  const json = (status, data) => {
    res.setHeader("Content-Type", "application/json");
    res.writeHead(status);
    res.end(JSON.stringify(data));
  };
  const trusted = req.headers.origin === store;
  if (trusted) {
    res.setHeader("Access-Control-Allow-Origin", store);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST");
  }
  if (req.method === "OPTIONS") return json(trusted ? 204 : 403, {});
  const navigation = action === "login" || action === "authorize";
  if (navigation ? req.method !== "GET" : !trusted || req.method !== "POST")
    return json(403, {});
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    return json(503, { error: "Session configuration required." });
  const key = hash(secret);
  const cookies = [];
  async function set(name, data, seconds = 0) {
    const value = seconds
      ? await new EncryptJWT(data)
          .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
          .setAudience(name)
          .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
          .encrypt(key)
      : "";
    if (value.length > 3900) throw Error("Session too large");
    cookies.push(
      "__Host-" +
        name +
        "=" +
        value +
        "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
        seconds,
    );
    res.setHeader("Set-Cookie", cookies);
  }
  async function read(name) {
    const part = req.headers.cookie
      ?.split(/; */)
      .find((c) => c.startsWith("__Host-" + name + "="));
    if (!part) return null;
    try {
      return (await jwtDecrypt(part.split("=")[1], key, { audience: name }))
        .payload;
    } catch {
      return null;
    }
  }
  const failed = page + "?signin=failed";
  try {
    if (action === "login") {
      const cfg = await discover();
      const state = random(),
        nonce = random(),
        verifier = random();
      await set("flow", { state, nonce, verifier }, 600);
      const params = new URLSearchParams({
        client_id: client,
        response_type: "code",
        redirect_uri: callback,
        scope: "openid email customer-account-api:full",
        state,
        nonce,
        code_challenge_method: "S256",
        code_challenge: hash(verifier).toString("base64url"),
      });
      return redirect(cfg.authorization_endpoint + "?" + params);
    }
    if (action === "authorize") {
      const flow = await read("flow");
      const code = url.searchParams.get("code");
      if (!flow || !code || flow.state !== url.searchParams.get("state"))
        return redirect(failed);
      await set("flow");
      const cfg = await discover();
      const token = await exchange(cfg, {
        grant_type: "authorization_code",
        code,
        redirect_uri: callback,
        code_verifier: flow.verifier,
      });
      if (!token?.id_token) return redirect(failed);
      const { payload } = await jwtVerify(token.id_token, cfg.keys, {
        issuer,
        audience: client,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "sub", "iat"],
      });
      if (payload.nonce !== flow.nonce) return redirect(failed);
      await set("identity", { id: token.id_token }, 86400);
      await set(
        "customer",
        {
          access: token.access_token,
          refresh: token.refresh_token,
          until: Date.now() + token.expires_in * 1000,
        },
        86400,
      );
      return redirect(page);
    }
    if (action === "logout") {
      const identity = await read("identity");
      for (const name of ["flow", "identity", "customer"]) await set(name);
      if (!identity) return redirect(store + "/");
      const cfg = await discover();
      return redirect(
        cfg.end_session_endpoint +
          "?" +
          new URLSearchParams({
            id_token_hint: identity.id,
            post_logout_redirect_uri: store + "/",
          }),
      );
    }
    if (
      !Object.hasOwn(operations, action) ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return json(400, {});
    const session = await read("customer");
    if (!session) return json(401, {});
    const cfg = await discover();
    if (session.until < Date.now() + 30000) {
      if (!session.refresh) return json(401, {});
      const token = await exchange(cfg, {
        grant_type: "refresh_token",
        refresh_token: session.refresh,
      });
      if (!token) return json(401, {});
      session.access = token.access_token;
      session.refresh = token.refresh_token || session.refresh;
      session.until = Date.now() + token.expires_in * 1000;
      await set("customer", session, 86400);
      if (token.id_token) await set("identity", { id: token.id_token }, 86400);
    }
    const response = await fetch(cfg.api, {
      method: "POST",
      headers: {
        Authorization: session.access,
        "Content-Type": "application/json",
        Origin: origin,
        "User-Agent": "TarushiAccount/1.0",
      },
      body: JSON.stringify({
        query: operations[action],
        variables: req.body || {},
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 401) return json(401, {});
    if (!response.ok) throw Error("Shopify unavailable");
    const result = await response.json();
    if (result.errors?.length) throw Error("API configuration");
    const error = result.data.result?.userErrors?.[0];
    if (error) return json(422, { error: error.message });
    return json(200, result.data.customer || { saved: true });
  } catch {
    if (navigation) return redirect(failed);
    if (action === "logout") return redirect(page + "?signin=logout-error");
    return json(502, {
      error:
        "Could not confirm the result. Reload your account before retrying.",
    });
  }
}
