// Checks the tcg-ai function with stand-ins for Supabase and OpenAI: node --experimental-strip-types test/ai.mjs
import assert from 'node:assert';
let handler, verdict = 'ok', reply, sent = [];
const vars = { OPENAI_API_KEY: 'k', SUPABASE_URL: 'http://sb', SUPABASE_PUBLISHABLE_KEYS: '{"default":"pub"}' };
globalThis.Deno = { env: { get: k => vars[k] }, serve: h => handler = h };
globalThis.fetch = async (url, o) => {
  sent.push({ url, body: JSON.parse(o.body), auth: o.headers.Authorization });
  return url.startsWith('http://sb') ? Response.json(verdict) : reply();
};
console.error = () => {};
await import('../supabase/functions/tcg-ai/index.ts');
const call = async body => { sent = []; return handler(new Request('http://f', { method: 'POST', headers: { Authorization: 'Bearer me' }, body: JSON.stringify(body) })); };
const code = async (body, want) => assert.equal((await (await call(body)).json()).code, want);

reply = () => Response.json({ data: [{ b64_json: btoa('jpegbytes') }] });
let r = await call({ action: 'picture', about: { idea: 'fire ghost', junk: 'x' } });
assert.equal(await r.text(), 'jpegbytes'); assert.equal(r.headers.get('content-type'), 'image/jpeg');
assert.equal(sent[0].auth, 'Bearer me'); assert.equal(sent[1].auth, 'Bearer k');
assert.match(sent[1].body.prompt, /fire ghost/); assert.doesNotMatch(sent[1].body.prompt, /junk/);

assert.match(sent[1].body.prompt, /richly coloured/);
await call({ action: 'picture', about: { name: 'a' }, style: 'sketch' });
assert.match(sent[1].body.prompt, /colouring-in page/); assert.doesNotMatch(sent[1].body.prompt, /richly coloured/);

reply = () => Response.json({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: '{"name":"Zib"}' }] }] });
r = await call({ action: 'ideas', keys: ['name', 'evil'], idea: 'x' });
assert.deepEqual(await r.json(), { name: 'Zib' }); assert.deepEqual(sent[1].body.text.format.schema.required, ['name']);

await code({ action: 'other' }, 'bad_request');
for (const v of ['not_member', 'daily_limit']) { verdict = v; await code({ action: 'picture', about: { name: 'a' } }, v); assert.equal(sent.length, 1, 'OpenAI must not be called'); }
verdict = 'ok';
const err = (status, c) => () => Response.json({ error: { code: c, message: '' } }, { status });
for (const [s, c, want] of [[401, 'x', 'bad_key'], [400, 'moderation_blocked', 'refused'], [429, 'insufficient_quota', 'no_credit'], [429, 'rate', 'rate_limited'], [500, 'x', 'ai_error']]) { reply = err(s, c); await code({ action: 'picture', about: { name: 'a' } }, want); }
delete vars.OPENAI_API_KEY; await code({ action: 'picture', about: { name: 'a' } }, 'no_key');
console.log('ai function ok');
