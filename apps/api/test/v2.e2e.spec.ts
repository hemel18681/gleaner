import { MailService } from "../src/mail/mail.service";
import { webhookAnswer, webhookError } from "../src/alerts/alerts.service";
import {
  EMAIL,
  PASSWORD,
  ROBOTS,
  SHOP,
  scraperBody,
  shopPage,
  startApp,
  TestApp,
  TestClient,
} from "./helpers";

const ALLOW_ALL = "User-agent: *\nAllow: /\n";
const PAGE2 = "https://shop.example/catalog?page=2";

/** The link at the end of the last email the app wrote, such as a reset or invite link. */
function lastLink(t: TestApp) {
  const outbox = t.app.get(MailService).testOutbox;
  const text = outbox[outbox.length - 1]?.text ?? "";
  const match = text.match(/http:\/\/localhost:3000\/\S+/);
  return match?.[0] ?? "";
}

describe("Gleaner v2", () => {
  let t: TestApp;
  let admin: TestClient;
  let scraperId: string;

  const shop = (
    prices: Record<string, string>,
    extra: { id: string; name: string; price: string }[] = [],
  ) =>
    shopPage([
      {
        id: "kettle",
        name: "Stovetop kettle",
        price: prices.kettle ?? "$40.00",
      },
      {
        id: "grinder",
        name: "Burr grinder",
        price: prices.grinder ?? "$120.00",
      },
      { id: "lamp", name: "Desk lamp, walnut", price: prices.lamp ?? "$64.00" },
      ...extra,
    ]);

  beforeAll(async () => {
    t = await startApp();
    admin = await t.signedIn();
    t.web.pages[ROBOTS] = ALLOW_ALL;
    t.web.pages[SHOP] = shop({});
    t.web.pages[PAGE2] = shopPage([]);
    scraperId = (await admin.post("/scrapers", scraperBody()).expect(201)).body
      .id;
    await admin.post(`/scrapers/${scraperId}/run`).expect(200);
  });
  afterAll(() => t.close());

  describe("addresses that are wrong", () => {
    it("answers 404, not a form error, for a malformed id", async () => {
      for (const path of [
        "/scrapers/not-an-id",
        "/items/123",
        "/runs/abc",
        "/alerts/xyz",
      ]) {
        const res = await admin.get(path).expect(404);
        expect(res.body.message).toMatch(/No such/);
      }
    });
  });

  describe("change history", () => {
    it("does not count the first run as changes", async () => {
      const feed = await admin
        .get(`/changes?scraperId=${scraperId}&count=true`)
        .expect(200);
      expect(feed.body.total).toBe(0);
    });

    it("shows the price an item had when it was new, not what it costs now", async () => {
      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shop({}, [
        { id: "mug", name: "Stoneware mug", price: "$12.00" },
      ]);
      await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shop({ kettle: "$30.00" }, [
        { id: "mug", name: "Stoneware mug", price: "$15.00" },
      ]);
      await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      const feed = await admin
        .get(`/changes?scraperId=${scraperId}`)
        .expect(200);
      const added = feed.body.changes.find(
        (c: { kind: string }) => c.kind === "new",
      );
      expect(added).toMatchObject({ title: "Stoneware mug", price: 12 });
    });

    it("filters changes by words and dates, counts them and exports them", async () => {
      const res = await admin.get(`/changes?q=kettle&count=true`).expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.changes[0]).toMatchObject({
        kind: "price_down",
        title: "Stovetop kettle",
      });
      const future = await admin
        .get("/changes?from=2099-01-01&count=true")
        .expect(200);
      expect(future.body.total).toBe(0);
      const csv = await admin
        .get("/changes/export?format=csv&q=kettle")
        .expect(200);
      expect(csv.headers["content-disposition"]).toMatch(
        /changes-\d{4}-\d{2}-\d{2}\.csv/,
      );
      expect(csv.text.split("\r\n")).toHaveLength(3);
    });

    it("exports the full price history", async () => {
      const res = await admin
        .get(`/scrapers/${scraperId}/history?format=csv`)
        .expect(200);
      expect(res.text).toContain("Stovetop kettle");
      expect(res.text.split("\r\n")[0]).toBe(
        "\ufeffat,item,key,price,currency,in_stock,run_id",
      );
    });

    it("finds items, scrapers and changes by name", async () => {
      const res = await admin.get("/search?q=KETTLE").expect(200);
      expect(res.body.items.map((i: { title: string }) => i.title)).toEqual([
        "Stovetop kettle",
      ]);
      expect(res.body.changes.length).toBeGreaterThan(0);
      const shopHit = await admin.get("/search?q=example").expect(200);
      expect(shopHit.body.scrapers).toHaveLength(1);
      await admin.get("/search?q=").expect(400);
    });

    it("sorts items by the biggest drop", async () => {
      const res = await admin
        .get(`/scrapers/${scraperId}/items?sort=drop&dir=asc`)
        .expect(200);
      expect(res.body.items[0].title).toBe("Stovetop kettle");
    });

    it("buckets days in the time zone asked for", async () => {
      const res = await admin.get("/overview?tz=Asia/Dhaka").expect(200);
      expect(res.body.changesByDay.length).toBeGreaterThan(0);
      await admin.get("/overview?tz=Mars/Base").expect(400);
    });
  });

  describe("changing the key field", () => {
    it("re-matches stored items so their history is kept, and sends no alerts for that run", async () => {
      await admin
        .post("/alerts", {
          name: "Anything new",
          kind: "new_item",
          channel: "webhook",
          webhookUrl: "https://hooks.slack.example/services/T/B/x",
        })
        .expect(201);
      const before = await admin
        .get(`/scrapers/${scraperId}/items?q=kettle`)
        .expect(200);
      const kettleId = before.body.items[0].id;
      const body = scraperBody({
        recipe: { ...scraperBody().recipe, key: "title" },
      });
      const saved = await admin.put(`/scrapers/${scraperId}`, body).expect(200);
      expect(saved.body.rematch).toMatchObject({
        from: "url",
        to: "title",
        kept: 4,
        total: 4,
      });

      t.clock.advance(60 * 24);
      t.web.posts = [];
      const run = await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      expect(run.body).toMatchObject({ itemsNew: 0, itemsRemoved: 0 });
      expect(t.web.posts).toHaveLength(0);
      const after = await admin
        .get(`/scrapers/${scraperId}/items?q=kettle`)
        .expect(200);
      expect(after.body.items[0].id).toBe(kettleId);
      const activity = await admin
        .get("/activity?category=scrapers")
        .expect(200);
      expect(activity.body.entries[0]).toMatchObject({
        action: "changed the recipe of",
        userName: "Ana Costa",
      });
      expect(activity.body.entries[0].detail).toMatch(
        /history kept for 4 of 4/,
      );
    });
  });

  describe("scrapers", () => {
    it("duplicates a scraper without its history, switched off", async () => {
      const copy = await admin
        .post(`/scrapers/${scraperId}/duplicate`)
        .expect(201);
      expect(copy.body).toMatchObject({
        name: "Example shop (copy)",
        enabled: false,
        items: 0,
      });
      const again = await admin
        .post(`/scrapers/${scraperId}/duplicate`)
        .expect(201);
      expect(again.body.name).toBe("Example shop (copy 2)");
      await admin.delete(`/scrapers/${copy.body.id}`).expect(204);
      await admin.delete(`/scrapers/${again.body.id}`).expect(204);
    });

    it("exports a recipe file that can be imported again", async () => {
      const res = await admin.get(`/scrapers/${scraperId}/recipe`).expect(200);
      const file = JSON.parse(res.text);
      expect(file).toMatchObject({ gleaner: "recipe", name: "Example shop" });
      const { gleaner, version, ...input } = file;
      expect([gleaner, version]).toEqual(["recipe", 1]);
      const imported = await admin
        .post("/scrapers", { ...input, name: "Imported shop" })
        .expect(201);
      await admin.delete(`/scrapers/${imported.body.id}`).expect(204);
    });
  });

  describe("stopping a run", () => {
    it("closes a run whose runner is gone and keeps it as Stopped", async () => {
      const now = t.clock.now();
      const [run] = await t.db.query<{ id: string }>(
        `insert into runs (scraper_id, trigger, runner, status, started_at) values ($1, 'manual', 'gone', 'running', $2) returning id`,
        [scraperId, now],
      );
      const res = await admin.post(`/runs/${run.id}/stop`).expect(200);
      expect(res.body).toMatchObject({ stopped: true });
      expect((await admin.get(`/runs/${run.id}`).expect(200)).body.status).toBe(
        "stopped",
      );
      await admin.post(`/runs/${run.id}/stop`).expect(409);
      expect(
        (await admin.get("/runs?status=stopped").expect(200)).body.total,
      ).toBe(1);
    });

    it("runs the same scraper again", async () => {
      const [last] = (
        await admin
          .get(`/runs?scraperId=${scraperId}&status=succeeded`)
          .expect(200)
      ).body.runs;
      t.clock.advance(60);
      const res = await admin.post(`/runs/${last.id}/rerun`).expect(200);
      expect(res.body.scraperId).toBe(scraperId);
    });
  });

  describe("alerts", () => {
    let alertId: string;

    it("keeps an alert to one item or to names with a word, and can be edited", async () => {
      const lamp = (
        await admin.get(`/scrapers/${scraperId}/items?q=lamp`).expect(200)
      ).body.items[0];
      const created = await admin
        .post("/alerts", {
          name: "Lamp under $60",
          itemId: lamp.id,
          kind: "price_below",
          threshold: 60,
          channel: "log",
        })
        .expect(201);
      alertId = created.body.id;
      expect(created.body).toMatchObject({
        itemTitle: "Desk lamp, walnut",
        scraperId,
      });
      expect(
        (await admin.get(`/alerts?itemId=${lamp.id}`).expect(200)).body,
      ).toHaveLength(1);

      const edited = await admin
        .put(`/alerts/${alertId}`, {
          name: "Lamps under $60",
          scraperId,
          keyword: "lamp",
          kind: "price_below",
          threshold: 60,
          channel: "email",
          email: "ana@gleaner.test",
        })
        .expect(200);
      expect(edited.body).toMatchObject({
        name: "Lamps under $60",
        keyword: "lamp",
        itemId: null,
        channel: "email",
        email: "ana@gleaner.test",
      });

      t.clock.advance(60 * 24);
      t.web.pages[SHOP] = shop({ kettle: "$10.00", lamp: "$55.00" }, [
        { id: "mug", name: "Stoneware mug", price: "$15.00" },
      ]);
      await admin.post(`/scrapers/${scraperId}/run`).expect(200);
      const { deliveries } = (await admin.get("/alerts/deliveries").expect(200))
        .body;
      const mine = deliveries.find(
        (d: { ruleName: string }) => d.ruleName === "Lamps under $60",
      );
      // No email server in tests, so it is written to the alert log and says why.
      expect(mine).toMatchObject({ status: "logged", matches: 1 });
      expect(mine.message).toContain("Desk lamp");
      expect(mine.message).not.toContain("kettle");
      expect(mine.error).toMatch(/SMTP_URL/);
    });

    it("asks for an address when sending by email", async () => {
      const res = await admin
        .post("/alerts", { name: "x", kind: "new_item", channel: "email" })
        .expect(400);
      expect(res.body.fields.email).toBeDefined();
    });

    it("keeps the saved webhook when an edit leaves it empty", async () => {
      const hook = await admin
        .post("/alerts", {
          name: "Hook",
          kind: "removed",
          channel: "webhook",
          webhookUrl: "https://hooks.slack.example/services/T/B/keep",
        })
        .expect(201);
      const edited = await admin
        .put(`/alerts/${hook.body.id}`, {
          name: "Hook renamed",
          kind: "removed",
          channel: "webhook",
          webhookUrl: null,
        })
        .expect(200);
      expect(edited.body.webhook).toBe(hook.body.webhook);
    });

    it("explains a failed test in words, and clears test messages", async () => {
      const hook = (await admin.get("/alerts").expect(200)).body.find(
        (a: { name: string }) => a.name === "Hook renamed",
      );
      t.web.webhookStatus = 404;
      const res = await admin.post(`/alerts/${hook.id}/test`).expect(200);
      expect(res.body.error).toMatch(/no longer exists/);
      t.web.webhookStatus = 200;
      const cleared = await admin
        .post("/alerts/deliveries/clear-tests")
        .expect(200);
      expect(cleared.body.removed).toBeGreaterThanOrEqual(1);
      const left = (await admin.get("/alerts/deliveries?limit=100").expect(200))
        .body.deliveries;
      expect(left.every((d: { test: boolean }) => !d.test)).toBe(true);
    });

    it("turns network failures into plain sentences", () => {
      expect(
        webhookError(
          "https://hooks.slack.com/x",
          Object.assign(new TypeError("fetch failed"), {
            cause: { code: "ECONNREFUSED" },
          }),
        ),
      ).toMatch(/connection was refused/);
      expect(
        webhookError(
          "https://x.test/h",
          Object.assign(new Error("t"), { name: "TimeoutError" }),
        ),
      ).toMatch(/within 10 seconds/);
      expect(webhookAnswer("https://discord.com/api/webhooks/1", 401)).toMatch(
        /^Discord answered 401/,
      );
    });
  });

  describe("accounts", () => {
    it("lists where you are signed in and signs out the others", async () => {
      const other = await t.signedIn();
      const list = await admin.get("/account/sessions").expect(200);
      expect(list.body.length).toBeGreaterThanOrEqual(2);
      expect(list.body[0].current).toBe(true);
      await admin.post("/account/sessions/sign-out-others").expect(200);
      await other.get("/scrapers").expect(401);
      await admin.get("/scrapers").expect(200);
    });

    it("ends the old session when the same browser signs in again", async () => {
      const browser = t.client();
      await browser
        .post("/auth/sign-in", { email: EMAIL, password: PASSWORD })
        .expect(200);
      const before = (await admin.get("/account/sessions").expect(200)).body
        .length;
      await browser
        .post("/auth/sign-in", { email: EMAIL, password: PASSWORD })
        .expect(200);
      expect(
        (await admin.get("/account/sessions").expect(200)).body.length,
      ).toBe(before);
      await browser.get("/scrapers").expect(200);
    });

    it("saves time zone and currency, and refuses a zone that does not exist", async () => {
      await admin
        .put("/account/preferences", {
          timeZone: "Asia/Dhaka",
          currency: "BDT",
          dateStyle: "month",
        })
        .expect(200);
      expect((await admin.get("/auth/me").expect(200)).body.user).toMatchObject(
        { timeZone: "Asia/Dhaka", currency: "BDT", dateStyle: "month" },
      );
      const bad = await admin
        .put("/account/preferences", {
          timeZone: "Nowhere/City",
          currency: "USD",
          dateStyle: "day",
        })
        .expect(400);
      expect(bad.body.fields.timeZone).toBeDefined();
    });

    it("needs the password to change the email", async () => {
      const res = await admin
        .put("/account/profile", {
          name: "Ana Costa",
          email: "ana2@gleaner.test",
        })
        .expect(400);
      expect(res.body.fields.password).toBeDefined();
    });

    it("resets a forgotten password with a one-use link", async () => {
      const visitor = t.client();
      const unknown = await visitor
        .post("/auth/forgot", { email: "nobody@gleaner.test" })
        .expect(202);
      const known = await visitor
        .post("/auth/forgot", { email: EMAIL })
        .expect(202);
      expect(unknown.body).toEqual(known.body); // the answer doesn't reveal who has an account
      const token = lastLink(t).split("token=")[1];
      expect(
        (await visitor.get(`/auth/reset/${token}`).expect(200)).body.email,
      ).toBe(EMAIL);
      await visitor
        .post("/auth/reset", { token, password: "a brand new password" })
        .expect(200);
      await visitor.get("/scrapers").expect(200); // signed in by the reset
      await visitor
        .post("/auth/reset", { token, password: "another password 1" })
        .expect(404);
      await admin.get("/scrapers").expect(401); // every other session ended
      await t
        .client()
        .post("/auth/sign-in", { email: EMAIL, password: PASSWORD })
        .expect(401);
      admin = t.client();
      await admin
        .post("/auth/sign-in", {
          email: EMAIL,
          password: "a brand new password",
        })
        .expect(200);
    });

    it("changes the password and signs out the other sessions", async () => {
      const other = t.client();
      await other
        .post("/auth/sign-in", {
          email: EMAIL,
          password: "a brand new password",
        })
        .expect(200);
      const wrong = await admin
        .post("/account/password", {
          current: "nope",
          next: "yet another pass 1",
        })
        .expect(400);
      expect(wrong.body.fields.current).toBeDefined();
      const res = await admin
        .post("/account/password", {
          current: "a brand new password",
          next: "yet another pass 1",
        })
        .expect(200);
      expect(res.body.signedOut).toBe(2); // the other browser and the one that used the reset link
      await other.get("/scrapers").expect(401);
      await admin.get("/scrapers").expect(200);
    });
  });

  describe("team", () => {
    let viewer: TestClient;

    it("invites a viewer with a one-use link", async () => {
      const invite = await admin
        .post("/team/invites", { email: "rafi@client.test", role: "viewer" })
        .expect(201);
      expect(invite.body.link).toMatch(/\/invite\//);
      expect(invite.body.emailed).toBe(false);
      const token = invite.body.link.split("/invite/")[1];
      viewer = t.client();
      const info = await viewer.get(`/auth/invite/${token}`).expect(200);
      expect(info.body).toMatchObject({
        email: "rafi@client.test",
        role: "viewer",
        invitedBy: "Ana Costa",
      });
      await viewer
        .post("/auth/invite/accept", {
          token,
          name: "Rafi Ahmed",
          password: "viewer password 1",
        })
        .expect(200);
      await t
        .client()
        .post("/auth/invite/accept", {
          token,
          name: "Again",
          password: "viewer password 1",
        })
        .expect(404);
    });

    it("lets a viewer look and export, but not change anything", async () => {
      await viewer.get("/scrapers").expect(200);
      await viewer.get(`/scrapers/${scraperId}/export`).expect(200);
      const res = await viewer.post(`/scrapers/${scraperId}/run`).expect(403);
      expect(res.body.message).toMatch(/Viewers/);
      await viewer
        .post("/alerts", { name: "x", kind: "new_item", channel: "log" })
        .expect(403);
      await viewer.post("/team/invites", { email: "x@y.test" }).expect(403);
      // Their own account is theirs to change.
      await viewer
        .put("/account/preferences", {
          timeZone: "UTC",
          currency: "USD",
          dateStyle: "day",
        })
        .expect(200);
    });

    it("changes roles and removes people, but never yourself", async () => {
      const team = await admin.get("/team").expect(200);
      const rafi = team.body.members.find(
        (m: { email: string }) => m.email === "rafi@client.test",
      );
      const me = team.body.members.find(
        (m: { email: string }) => m.email === EMAIL,
      );
      await admin.put(`/team/${me.id}/role`, { role: "viewer" }).expect(403);
      await admin.delete(`/team/${me.id}`).expect(403);
      await admin.put(`/team/${rafi.id}/role`, { role: "admin" }).expect(200);
      await viewer
        .post("/alerts", {
          name: "Now allowed",
          kind: "new_item",
          channel: "log",
        })
        .expect(201);
      await admin.delete(`/team/${rafi.id}`).expect(204);
      await viewer.get("/scrapers").expect(401);
    });

    it("records who did what", async () => {
      const res = await admin.get("/activity?category=team&days=1").expect(200);
      expect(res.body.entries.map((e: { action: string }) => e.action)).toEqual(
        expect.arrayContaining([
          "invited",
          "joined the team",
          "changed the role of",
          "removed",
        ]),
      );
      const csv = await admin.get("/activity/export?days=7").expect(200);
      expect(csv.text.split("\r\n")[0]).toBe(
        "\ufeffat,who,category,action,target,detail",
      );
    });
  });
});

describe("public demo, v2", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startApp({ PUBLIC_DASHBOARD: "true" });
  });
  afterAll(() => t.close());

  it("never shows the team or the activity log to visitors", async () => {
    const visitor = t.client();
    await visitor.get("/team").expect(401);
    await visitor.get("/activity").expect(401);
    expect(
      (await visitor.get("/auth/me").expect(200)).body.demoShopUrl,
    ).toMatch(/\/demo-shop$/);
  });
});
