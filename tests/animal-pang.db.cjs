// Local in-memory PostgreSQL only. Run with @electric-sql/pglite installed.
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const test = require("node:test");
const limitMigration = "20270101051348_animal_pang_daily_attempt_limit.sql";
const readMigration = name => fs.readFileSync(path.join(__dirname, "../supabase/migrations", name), "utf8");
async function animalDatabase(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql as $$select null::uuid$$;
 create table public.accounts(nickname text primary key,pw_hash text,member_departed boolean default false,is_admin boolean default false);
 insert into public.accounts values ('구나','test',false,true),('B','test',false,true),('C','test',false,false),('D','test',true,false);`);
  for (const name of [
    "202612210001_daily_food_hunt.sql",
    "20261221063048_food_hunt_standings.sql",
    "20261221065312_food_hunt_club_share.sql",
    "20261221092600_animal_pang_daily.sql",
    "20261221092638_animal_pang_private_policies.sql",
    "20261221120800_animal_pang_members.sql",
    "20261221145243_animal_pang_midnight_finish.sql",
    "20261228062709_animal_pang_dec31_attempt_limit.sql",
    limitMigration,
  ])
    await db.exec(readMigration(name));
  return db;
}

test("Daily KST limit: ten distinct runs, retries, other players and the last midnight finish", async t => {
  const db = await animalDatabase(t);
  const day = "2026-12-31";
  // Freeze the clock only in this isolated database, keeping the real KST conversion.
  const at = async utc => {
    const sql = readMigration(limitMigration).replace("statement_timestamp()", "timestamptz '" + utc + "'");
    await db.exec("reset role;" + sql + "\nset role anon;");
  };
  const stats = { score: 32150, moves: 20, combo: 5, gold: 12, fevers: 2, cleared: 144 };
  const call = async (action, date, id = null, nick = "B", data = stats) =>
    (await db.query("select public.animal_pang($1,'test',$2,$3,$4,$5) as result", [nick,action,date,id,data])).rows[0].result;
  const normal = async date => {
    assert.equal((await call("board",date)).attempt_limit, null);
    for(let i=1;i<=11;i++)
      assert.equal((await call("start",date,crypto.randomUUID())).mine.tries,i);
  };
  await at("2026-12-30 14:59:59+00");
  await normal("2026-12-30");
  await at("2026-12-30 15:00:00+00");
  assert.equal((await call("board",day)).attempt_limit,10);
  assert.equal((await call("board",day)).mine,null);
  const ids = Array.from({length:11},()=>crypto.randomUUID());
  assert.equal((await call("finish",day,ids[0])).mine.tries,1);
  for(let i=1;i<10;i++) assert.equal((await call("start",day,ids[i])).mine.tries,i+1);
  assert.equal((await call("start",day,ids[9])).mine.tries,10);
  for (const action of ["start","finish"]) assert.equal((await call(action,day,ids[10])).error,"attempt_limit");
  assert.equal((await call("start",day,ids[10],"C")).mine.tries,1);
  assert.equal((await call("finish",day,ids[1],"B",{...stats,score:15000})).mine.best,stats.score);
  assert.equal((await call("share",day,null,"B",{tries:10,best:stats.score})).status,"queued");
  await at("2026-12-31 14:59:59+00");
  assert.equal((await call("start",day,ids[10])).error,"attempt_limit");
  await at("2026-12-31 15:00:00+00");
  assert.equal((await call("start",day,ids[10])).error,"day");
  assert.equal((await call("finish",day,ids[10])).error,"day");
  assert.equal((await call("board",day,ids[9])).resumable,true);
  const end = await call("finish",day,ids[9],"B",{...stats,score:50000});
  assert.deepEqual([end.day,end.mine.tries,end.mine.best,end.mine.place],[day,10,50000,1]);
  for (const [utc, date] of [
    ["2026-12-31 15:00:00+00", "2027-01-01"],
    ["2027-01-01 15:00:00+00", "2027-01-02"],
    ["2027-12-31 00:00:00+00", "2027-12-31"],
    ["2028-02-29 05:00:00+00", "2028-02-29"],
  ]) {
    await at(utc);
    const board = await call("board", date);
    assert.equal(board.attempt_limit, 10);
    assert.equal(board.mine, null);
    for (let i = 0; i < 10; i++) assert.equal((await call("start", date, ids[i])).mine.tries, i + 1);
    assert.equal((await call("finish", date, ids[9])).mine.tries, 10);
    for (const action of ["start", "finish"])
      assert.equal((await call(action, date, ids[10])).error, "attempt_limit");
  }
});

test("animal records, ranking, sharing, snack compatibility", async (t) => {
  const db = await animalDatabase(t);
  await db.exec(
    "insert into food_hunt_private.club_worker(key_digest) select encode(sha256(convert_to('local-key','UTF8')),'hex');set role anon",
  );
  const call = async (sql, params) =>
    (await db.query("select public." + sql + " as data", params)).rows[0].data;
  const rpc = (action = "board", id = null, stats = null, who = "구나", d = null, h = "test") =>
    call("animal_pang($1,$2,$3,$4,$5,$6)", [who, h, action, d, id, stats]);
  const worker = (ticket = null, key = "local-key") => call("club_game_dispatch($1,$2)", [key, ticket]);
  const { today, seed } = await rpc();
  assert.equal(seed, +today.replaceAll("-", ""));
  const id = crypto.randomUUID(),
    id2 = crypto.randomUUID(),
    id3 = crypto.randomUUID();
  const stats = { score: 32150, moves: 20, combo: 5, gold: 12, fevers: 2, cleared: 144 };
  const start = (i) => rpc("start", i, null, "구나", today);
  const finish = (i, s = stats) => rpc("finish", i, s, "구나", today);
  const share = (tries = 2, best = 32150) => rpc("share", null, { tries, best }, "구나", today);
  for (const who of ["B", "C"]) assert.equal((await rpc("board", null, null, who)).seed, seed);
  for (const who of ["D", "unknown"]) {
    for (const action of ["board", "start", "finish", "share"])
      assert.equal((await rpc(action, id, stats, who, today)).error, "account");
  }
  assert.equal((await rpc("board", null, null, "C", null, "bad")).error, "account");
  assert.equal((await rpc("board", null, null, "구나", null, "bad")).error, "account");
  assert.equal((await rpc("start", id, null, "구나", "2001-01-01")).error, "day");
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const late = crypto.randomUUID(),
    abandoned = crypto.randomUUID();
  await db.exec("reset role");
  await db.query(
    `insert into animal_private.runs(play_day,nickname,run_id,started_at)
    values ($1,'B',$2,($1::date+time '23:58') at time zone 'Asia/Seoul'),
           ($1,'B',$3,($1::date+time '23:59') at time zone 'Asia/Seoul')`,
    [yesterday, abandoned, late],
  );
  await db.exec("set role anon");
  const prior = (action, run, who = "B", data = stats) => rpc(action, run, data, who, yesterday);
  assert.equal((await prior("board", late)).resumable, true);
  assert.equal((await prior("start", late)).error, "day");
  assert.equal((await prior("finish", late, "C")).error, "day");
  for (const wrong of [null, abandoned, crypto.randomUUID()])
    assert.equal((await prior("finish", wrong)).error, "day");
  const saved = await prior("finish", late);
  assert.deepEqual(
    [saved.day, saved.today, saved.mine.tries, saved.mine.finished, saved.mine.best],
    [yesterday, today, 2, 1, 32150],
  );
  assert.equal((await prior("finish", late, "B", { ...stats, score: 90000 })).mine.best, 32150);
  assert.equal((await prior("board", late)).resumable, false);
  assert.equal((await prior("finish", abandoned)).error, "day");
  assert.equal((await prior("share", late)).error, "day");
  assert.equal((await rpc("board", null, null, "B")).mine, null);
  assert.equal((await share()).error, "incomplete");
  await start(id);
  assert.equal((await start(id)).mine.tries, 1);
  assert.equal((await finish(id)).mine.best, 32150);
  assert.equal((await finish(id, { ...stats, score: 90000 })).mine.best, 32150);
  await finish(id2, { ...stats, score: 15000 });
  const result = await start(id2);
  assert.deepEqual([result.mine.tries, result.mine.best, result.mine.place], [2, 32150, 1]);
  await rpc("finish", id, stats, "B", today);
  assert.equal((await rpc("start", id, null, "C", today)).mine.tries, 1);
  const member = await rpc("finish", id, { ...stats, score: 75000 }, "C", today);
  assert.deepEqual([member.mine.place, member.mine.best, member.people.length], [1, 75000, 3]);
  assert.deepEqual(
    member.history.map((run) => run.score),
    [75000],
  );
  assert.equal((await rpc()).history.length, 2);
  assert.equal((await rpc()).mine.place, 2);
  assert.equal((await share(1)).error, "stale");
  assert.equal((await share()).status, "queued");
  assert.equal((await worker(null, "bad")).error, "worker");
  const claim = await worker();
  assert.deepEqual(
    [claim.game, claim.tries, claim.best, claim.place, claim.tied],
    ["animal", 2, 32150, 2, true],
  );
  assert.equal((await share()).status, "claimed");
  assert.equal((await worker()).idle, true);
  assert.equal((await worker(claim.ticket)).ack, true);
  assert.equal((await share()).status, "sent");
  await finish(id3, { ...stats, score: 76000 });
  assert.equal((await share(3, 76000)).status, "queued");
  const next = await worker();
  assert.equal(next.place, 1);
  assert.notEqual(next.ticket, claim.ticket);
  assert.equal((await worker(next.ticket)).ack, true);
  assert.equal((await rpc("share", null, { tries: 1, best: 75000 }, "C", today)).status, "queued");
  const memberShare = await worker();
  assert.deepEqual([memberShare.nickname, memberShare.best, memberShare.place], ["C", 75000, 2]);
  assert.equal((await worker(memberShare.ticket)).ack, true);
  await db.exec(
    "reset role;insert into public.food_hunt_boards values((now() at time zone 'Asia/Seoul')::date,array[0,8,76]); set role anon",
  );
  for (const pos of [0, 8, 76]) await call("food_hunt_daily($1,$2,$3,$4)", ["B", "test", today, pos]);
  assert.equal((await call("food_hunt_share($1,$2,$3,true)", ["B", "test", today])).status, "queued");
  const snack = await worker();
  assert.equal(snack.tries, 3);
  assert.equal(snack.game, undefined);
  assert.equal((await worker(snack.ticket)).ack, true);
});
