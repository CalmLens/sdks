import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import commenterIds from "../../../integrations/wordpress/tests/fixtures/commenter-ids.json";
import {
  convertComments,
  convertDisqus,
  convertOpenWeb,
  convertWordPress,
  type DiscussionImportLine,
  type DiscussionImportResult,
  htmlToText,
  parseCsv,
  sendCommentImport,
  wordPressCommenterId,
} from "../../src/cli/comments";

const ids = (lines: DiscussionImportLine[]) => lines.map((line) => line.id);

describe("OpenWeb", () => {
  // A reply listed before its parent, a quoted body with a comma, a line break and quotes, epoch
  // seconds, and a rejected and a deleted comment.
  const csv = [
    "MessageID,ParentID,RootCommentID,Type,PostID,PostURL,PostTitle,UserID,DisplayName,Email,Content,WrittenAt,Status",
    'm3,m1,m1,reply,article-1,https://news.example/a/1,"Budget, explained",u2,Bo,bo@example.com,"Agreed, ""fully""\nand more",1700000300,approved',
    'm1,,,comment,article-1,https://news.example/a/1,"Budget, explained",u1,Ada,,<p>First &amp; best</p>,1700000000,approved',
    "m2,,,comment,article-2,not-a-url,Other,u3,Cy,not-an-email,Spam link,1700000100,rejected",
    "m4,,,comment,article-2,,Other,u4,Di,,Gone,1700000200,deleted",
    ",,,comment,article-2,,Other,u4,Di,,No ID,1700000200,approved",
  ].join("\r\n");

  test("converts rows to import lines, parents before replies", () => {
    const { lines, skipped, orphans } = convertOpenWeb(csv);
    expect(ids(lines)).toEqual(["m1", "m3", "m2", "m4"]);
    expect(skipped).toBe(1);
    expect(orphans).toBe(0);
    expect(lines[0]).toEqual({
      id: "m1",
      parentId: null,
      thread: { key: "article-1", url: "https://news.example/a/1", title: "Budget, explained" },
      author: { id: "u1", name: "Ada", email: null },
      body: "First & best",
      createdAt: 1_700_000_000_000,
      status: "published",
    });
    expect(lines[1]).toMatchObject({
      parentId: "m1",
      author: { email: "bo@example.com" },
      body: 'Agreed, "fully"\nand more',
    });
    expect(lines[2]).toMatchObject({
      status: "removed",
      thread: { url: null },
      author: { email: null },
    });
    expect(lines[3]?.status).toBe("deleted");
  });

  test("matches column names whatever their case or punctuation, including UserDisplayName", () => {
    const { lines, warnings } = convertOpenWeb(
      "message_id,parent_id,post_id,user_id,UserDisplayName,text,created_at,status\nx1,,p1,u1,Ada,Hi,2024-01-02T03:04:05Z,approved\n",
    );
    expect(warnings).toEqual([]);
    expect(lines).toEqual([
      expect.objectContaining({
        id: "x1",
        thread: { key: "p1", url: null, title: null },
        author: { id: "u1", name: "Ada", email: null },
        createdAt: Date.UTC(2024, 0, 2, 3, 4, 5),
      }),
    ]);
  });

  test("sets the thread namespace when given", () => {
    const { lines } = convertOpenWeb(
      "MessageID,PostID,DisplayName,Content,WrittenAt,MessageStatus\nx1,p1,Ada,Hi,1700000000,approved\n",
      { namespace: "blog" },
    );
    expect(lines[0]?.thread).toEqual({
      namespace: "blog",
      key: "p1",
      url: null,
      title: null,
    });
  });

  test("reads content given as a list of text parts", () => {
    const { lines } = convertOpenWeb(
      `MessageID,PostID,Content,WrittenAt\nx1,p1,"[{""type"":""text"",""text"":""Hello""},{""type"":""text"",""text"":""again""}]",1700000000\n`,
    );
    expect(lines[0]?.body).toBe("Hello\n\nagain");
  });

  test("names the missing column when the file isn't an OpenWeb export", () => {
    expect(() => convertOpenWeb("foo,bar\n1,2\n")).toThrow(/no id column/);
  });

  test("merges export windows, keeping one copy of a comment in two windows", () => {
    const header = "MessageID,ParentID,PostID,Content,WrittenAt\n";
    const { lines } = convertComments("openweb", [
      `${header}a,,p,first,1700000000\nb,a,p,reply,1700000100\n`,
      `${header}b,a,p,reply edited,1700000100\nc,,p,later,1700000200\n`,
    ]);
    expect(ids(lines)).toEqual(["a", "b", "c"]);
    expect(lines[1]?.body).toBe("reply edited");
  });

  test("keeps a reply's parent when the parent is in another export window", () => {
    const header = "MessageID,ParentID,PostID,Content,WrittenAt\n";
    const { lines, orphans } = convertComments("openweb", [
      `${header}a,,p,first,1700000000\n`,
      `${header}r,a,p,reply a week later,1700600000\n`,
    ]);
    expect(lines.map(({ id, parentId }) => ({ id, parentId }))).toEqual([
      { id: "a", parentId: null },
      { id: "r", parentId: "a" },
    ]);
    expect(orphans).toBe(0);
  });
  test("groups email-less OpenWeb guests by normalised name and shares one anonymous guest", () => {
    const { lines } = convertOpenWeb(
      [
        "MessageID,PostID,DisplayName,Content,WrittenAt",
        "o1,p1,Guest,First anonymous,1700000000",
        "o2,p1,,Unnamed guest,1700000010",
        "o3,p1,Anonymous,Third anonymous,1700000020",
        "o4,p1,  Sam   Lee ,First Sam,1700000030",
        "o5,p1,sam lee,Second Sam,1700000040",
      ].join("\n"),
    );
    expect(lines.slice(0, 3).map((entry) => entry.author.id)).toEqual([
      "openweb-guest:anonymous",
      "openweb-guest:anonymous",
      "openweb-guest:anonymous",
    ]);
    expect(lines.slice(3).map((entry) => entry.author.id)).toEqual([
      "openweb-guest:sam lee",
      "openweb-guest:sam lee",
    ]);
  });
});

describe("Disqus", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<disqus xmlns="http://disqus.com" xmlns:dsq="http://disqus.com/disqus-internals">
  <category dsq:id="1"><forum>news</forum><title>General</title></category>
  <thread dsq:id="t1">
    <id>article-1842</id><forum>news</forum><category dsq:id="1"/>
    <link>https://news.example/a/1842</link><title>A &amp; B</title>
    <createdAt>2020-01-01T00:00:00Z</createdAt>
  </thread>
  <thread dsq:id="t2"><id/><link>https://news.example/a/7</link><title>Seven</title></thread>
  <post dsq:id="p2">
    <message><![CDATA[<p>Reply with <b>bold</b></p><p>Second</p>]]></message>
    <createdAt>2020-01-02T00:00:00Z</createdAt>
    <isDeleted>false</isDeleted><isSpam>false</isSpam>
    <author><email>Bo@Example.com</email><name>Bo</name><isAnonymous>false</isAnonymous><username>bo</username></author>
    <thread dsq:id="t1"/><parent dsq:id="p1"/>
  </post>
  <post dsq:id="p1">
    <message><![CDATA[Top]]></message>
    <createdAt>2020-01-01T12:00:00Z</createdAt>
    <isDeleted>false</isDeleted><isSpam>false</isSpam>
    <author><name>Guest</name><isAnonymous>true</isAnonymous></author>
    <thread dsq:id="t1"/>
  </post>
  <post dsq:id="p3">
    <message><![CDATA[Spam]]></message><createdAt>2020-01-03T00:00:00Z</createdAt>
    <isDeleted>false</isDeleted><isSpam>true</isSpam>
    <author><name>S</name><isAnonymous>true</isAnonymous></author><thread dsq:id="t2"/>
  </post>
  <post dsq:id="p4">
    <message><![CDATA[Bye]]></message><createdAt>2020-01-04T00:00:00Z</createdAt>
    <isDeleted>true</isDeleted><isSpam>false</isSpam>
    <author><name>D</name><isAnonymous>true</isAnonymous></author><thread dsq:id="t2"/><parent dsq:id="gone"/>
  </post>
  <post dsq:id="p5">
    <message><![CDATA[Named without email]]></message><createdAt>2020-01-05T00:00:00Z</createdAt>
    <isDeleted>false</isDeleted><isSpam>false</isSpam>
    <author><name>NoEmail</name><isAnonymous>false</isAnonymous><username>noemail</username></author><thread dsq:id="t1"/>
  </post>
</disqus>`;

  test("converts posts with their threads, parents before replies", () => {
    const { lines, orphans } = convertDisqus(xml);
    expect(ids(lines)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(lines[0]).toEqual({
      id: "p1",
      parentId: null,
      thread: { key: "article-1842", url: "https://news.example/a/1842", title: "A & B" },
      author: { id: "disqus-guest:anonymous", name: "Guest", email: null },
      body: "Top",
      createdAt: Date.UTC(2020, 0, 1, 12),
      status: "published",
    });
    // A Disqus user with an email has no author.id so they can reclaim posts by email-code sign-in.
    expect(lines[1]).toMatchObject({
      parentId: "p1",
      author: { name: "Bo", email: "bo@example.com" },
      body: "Reply with bold\n\nSecond",
    });
    expect(lines[1]?.author.id).toBeUndefined();
    // A guest with an email address has no ID: whoever signs in with that address is them.
    expect(
      convertDisqus(
        xml.replace("<name>Guest</name>", "<name>Guest</name><email>g@example.com</email>"),
      ).lines[0]?.author,
    ).toEqual({ name: "Guest", email: "g@example.com" });
    // Email-less anonymous and repeated guest names are grouped rather than split per post.
    const repeatGuests = convertDisqus(
      xml.replace(
        '<post dsq:id="p5">',
        `<post dsq:id="p6"><message>Anon 2</message><createdAt>2020-01-06T00:00:00Z</createdAt><isDeleted>false</isDeleted><isSpam>false</isSpam><author><name>Anonymous</name><isAnonymous>true</isAnonymous></author><thread dsq:id="t1"/></post><post dsq:id="p7"><message>S 2</message><createdAt>2020-01-07T00:00:00Z</createdAt><isDeleted>false</isDeleted><isSpam>false</isSpam><author><name>  s </name><isAnonymous>true</isAnonymous></author><thread dsq:id="t2"/></post><post dsq:id="p5">`,
      ),
    ).lines;
    expect(repeatGuests.find((entry) => entry.id === "p6")?.author.id).toBe(
      "disqus-guest:anonymous",
    );
    expect(repeatGuests.find((entry) => entry.id === "p7")?.author.id).toBe("disqus-guest:s");
    // A thread without an identifier is keyed by its link.
    expect(lines[2]).toMatchObject({
      status: "removed",
      thread: { key: "https://news.example/a/7" },
    });
    // A reply to a post missing from the export becomes top-level.
    expect(lines[3]).toMatchObject({ status: "deleted", parentId: null });
    // A registered Disqus user without an email keeps disqus:<username>.
    expect(lines[4]?.author).toEqual({ id: "disqus:noemail", name: "NoEmail", email: null });
    expect(orphans).toBe(1);
  });

  test("parses <isClosed>true</isClosed> on a Disqus thread as status closed", () => {
    const closedXml = xml
      .replace('<thread dsq:id="t1">', '<thread dsq:id="t1">\n    <isClosed>true</isClosed>')
      .replace('<thread dsq:id="t2">', '<thread dsq:id="t2"><isClosed>false</isClosed>');
    const { lines } = convertDisqus(closedXml);
    expect(lines.find((entry) => entry.id === "p1")?.thread.status).toBe("closed");
    expect(lines.find((entry) => entry.id === "p3")?.thread.status).toBeUndefined();
  });
});

describe("WordPress", () => {
  const wxr = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:wp="http://wordpress.org/export/1.2/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <title>Blog</title>
  <item>
    <title><![CDATA[Hello &amp; welcome]]></title>
    <link>https://blog.example/hello/</link>
    <wp:post_id>42</wp:post_id>
    <wp:post_type><![CDATA[post]]></wp:post_type>
    <wp:comment>
      <wp:comment_id>8</wp:comment_id>
      <wp:comment_author><![CDATA[Ann]]></wp:comment_author>
      <wp:comment_author_email><![CDATA[ann@example.com]]></wp:comment_author_email>
      <wp:comment_date><![CDATA[2024-03-01 10:30:00]]></wp:comment_date>
      <wp:comment_date_gmt><![CDATA[2024-03-01 09:30:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Thanks!<br />Line two]]></wp:comment_content>
      <wp:comment_approved><![CDATA[1]]></wp:comment_approved>
      <wp:comment_type><![CDATA[comment]]></wp:comment_type>
      <wp:comment_parent>7</wp:comment_parent>
      <wp:comment_user_id>0</wp:comment_user_id>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>7</wp:comment_id>
      <wp:comment_author><![CDATA[Admin]]></wp:comment_author>
      <wp:comment_author_email><![CDATA[]]></wp:comment_author_email>
      <wp:comment_date_gmt><![CDATA[2024-03-01 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[First]]></wp:comment_content>
      <wp:comment_approved><![CDATA[1]]></wp:comment_approved>
      <wp:comment_type><![CDATA[]]></wp:comment_type>
      <wp:comment_parent>0</wp:comment_parent>
      <wp:comment_user_id>1</wp:comment_user_id>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>9</wp:comment_id>
      <wp:comment_author><![CDATA[Other blog]]></wp:comment_author>
      <wp:comment_date_gmt><![CDATA[2024-03-02 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Linked]]></wp:comment_content>
      <wp:comment_approved><![CDATA[1]]></wp:comment_approved>
      <wp:comment_type><![CDATA[pingback]]></wp:comment_type>
      <wp:comment_parent>0</wp:comment_parent>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>10</wp:comment_id>
      <wp:comment_author><![CDATA[Spammer]]></wp:comment_author>
      <wp:comment_date_gmt><![CDATA[2024-03-03 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Buy]]></wp:comment_content>
      <wp:comment_approved><![CDATA[spam]]></wp:comment_approved>
      <wp:comment_parent>0</wp:comment_parent>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>12</wp:comment_id>
      <wp:comment_author><![CDATA[Bot]]></wp:comment_author>
      <wp:comment_date_gmt><![CDATA[2024-03-05 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Agreed, buy]]></wp:comment_content>
      <wp:comment_approved><![CDATA[1]]></wp:comment_approved>
      <wp:comment_parent>10</wp:comment_parent>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>13</wp:comment_id>
      <wp:comment_author><![CDATA[Held]]></wp:comment_author>
      <wp:comment_date_gmt><![CDATA[2024-03-06 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Waiting]]></wp:comment_content>
      <wp:comment_approved><![CDATA[0]]></wp:comment_approved>
      <wp:comment_parent>0</wp:comment_parent>
    </wp:comment>
    <wp:comment>
      <wp:comment_id>11</wp:comment_id>
      <wp:comment_author><![CDATA[Gone]]></wp:comment_author>
      <wp:comment_date_gmt><![CDATA[2024-03-04 09:00:00]]></wp:comment_date_gmt>
      <wp:comment_content><![CDATA[Bin]]></wp:comment_content>
      <wp:comment_approved><![CDATA[trash]]></wp:comment_approved>
      <wp:comment_parent>0</wp:comment_parent>
    </wp:comment>
  </item>
</channel>
</rss>`;

  test("converts each post's comments, parents before replies, without pingbacks or spam", () => {
    const { lines, skipped } = convertWordPress(wxr);
    expect(ids(lines)).toEqual(["7", "8", "11", "13"]);
    // The pingback, the spam and the reply to it.
    expect(skipped).toBe(3);
    expect(lines[1]).toEqual({
      id: "8",
      parentId: "7",
      thread: { key: "42", url: "https://blog.example/hello/", title: "Hello & welcome" },
      // A guest with an email address is whoever signs in with it.
      author: { name: "Ann", email: "ann@example.com" },
      body: "Thanks!\nLine two",
      createdAt: Date.UTC(2024, 2, 1, 9, 30),
      status: "published",
    });
    expect(lines[0]?.author.id).toBe("wp-user-1");
    expect(lines[2]?.status).toBe("deleted");
    expect(lines[3]?.status).toBe("removed");
  });
});

// The CalmLens WordPress plugin signs readers in, and imports, with the same IDs: its PHPUnit tests
// check this fixture too, so imported comments and the signed-in reader are one commenter.
test("WordPress commenter IDs match the WordPress plugin's", () => {
  for (const { userId, email, commentId, commenterId } of commenterIds.cases) {
    expect(wordPressCommenterId(String(userId), email, String(commentId))).toBe(commenterId);
  }
});

test("parseCsv keeps quoted commas, quotes and line breaks", () => {
  expect(parseCsv('a,"b,c","d ""e""\nf"\r\n1,2,3')).toEqual([
    ["a", "b,c", 'd "e"\nf'],
    ["1", "2", "3"],
  ]);
});

describe("sendCommentImport", () => {
  const lines = Array.from(
    { length: 2_500 },
    (_, i): DiscussionImportLine => ({
      id: `c${i}`,
      parentId: null,
      thread: { key: "t" },
      author: { id: "a", name: "A" },
      body: "x",
      createdAt: i,
      status: "published",
    }),
  );

  test("sends batches of 1,000 and resumes after the last batch sent", async () => {
    const directory = await mkdtemp(join(tmpdir(), "calmlens-import-"));
    const statePath = join(directory, "export.csv.calmlens-import.json");
    const sent: { first: string | undefined; size: number; classify?: boolean }[] = [];
    const ok = (count: number): DiscussionImportResult => ({
      imported: count,
      updated: 0,
      skipped: 0,
      failed: [],
    });
    try {
      // The second batch fails, as a dropped connection would.
      await expect(
        sendCommentImport({
          project: "proj_1",
          from: "openweb",
          lines,
          statePath,
          send: async ({ posts }) => {
            if (sent.length === 1) throw new Error("connection reset");
            sent.push({ first: posts[0]?.id, size: posts.length });
            return {
              imported: posts.length - 1,
              updated: 0,
              skipped: 0,
              failed: [{ id: "c5", code: "comment/invalid" }],
            };
          },
        }),
      ).rejects.toThrow("connection reset");
      expect(JSON.parse(await readFile(statePath, "utf8")).done).toBe(1_000);

      sent.length = 0;
      const result = await sendCommentImport({
        project: "proj_1",
        from: "openweb",
        lines,
        statePath,
        send: async ({ posts }) => {
          sent.push({ first: posts[0]?.id, size: posts.length });
          return posts[0]?.id === "c2000"
            ? {
                imported: 499,
                updated: 0,
                skipped: 0,
                failed: [{ id: "c2499", code: "comment/invalid" }],
              }
            : ok(posts.length);
        },
      });
      expect(sent).toEqual([
        { first: "c1000", size: 1_000 },
        { first: "c2000", size: 500 },
      ]);
      // The totals cover the interrupted run's batch too.
      expect(result).toEqual({
        imported: 2_498,
        updated: 0,
        skipped: 0,
        failed: [
          { id: "c5", code: "comment/invalid" },
          { id: "c2499", code: "comment/invalid" },
        ],
        resumedAt: 1_000,
      });
      // Finished: the progress is gone, so the next run starts over.
      expect(await Bun.file(statePath).exists()).toBe(false);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("starts over when the saved progress is for another project", async () => {
    const directory = await mkdtemp(join(tmpdir(), "calmlens-import-"));
    const statePath = join(directory, "state.json");
    try {
      await Bun.write(
        statePath,
        JSON.stringify({
          project: "proj_other",
          from: "openweb",
          lines: 2_500,
          first: "c0",
          done: 2_000,
        }),
      );
      const firsts: (string | undefined)[] = [];
      await sendCommentImport({
        project: "proj_1",
        from: "openweb",
        lines,
        statePath,
        send: async ({ posts }) => {
          firsts.push(posts[0]?.id);
          return { imported: posts.length, updated: 0, skipped: 0, failed: [] };
        },
      });
      expect(firsts).toEqual(["c0", "c1000", "c2000"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("sends 100 a batch when classifying, and update with each batch, counting updates", async () => {
    const directory = await mkdtemp(join(tmpdir(), "calmlens-import-"));
    try {
      const sent: { size: number; classify?: boolean; update?: boolean }[] = [];
      const result = await sendCommentImport({
        project: "proj_1",
        from: "openweb",
        lines: lines.slice(0, 250),
        classify: true,
        update: true,
        statePath: join(directory, "state.json"),
        send: async ({ posts, classify, update }) => {
          sent.push({ size: posts.length, classify, update });
          return { imported: 0, updated: posts.length, skipped: 0, failed: [] };
        },
      });
      expect(sent).toEqual([
        { size: 100, classify: true, update: true },
        { size: 100, classify: true, update: true },
        { size: 50, classify: true, update: true },
      ]);
      expect(result.updated).toBe(250);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("conversion checks", () => {
  const openWeb = (
    rows: string[],
    header = "MessageID,PostID,DisplayName,Content,WrittenAt,MessageStatus",
  ) => convertOpenWeb([header, ...rows].join("\n"));

  test("reads OpenWeb's MessageStatus: rejected and spam are removed, deleted is deleted", () => {
    const { lines, warnings } = openWeb([
      "m1,p1,Ada,Fine,1700000000,approved",
      "m2,p1,Bo,Rejected,1700000001,rejected",
      "m3,p1,Cy,Spam,1700000002,spam",
      "m4,p1,Di,Gone,1700000003,deleted",
    ]);
    expect(lines.map((line) => [line.id, line.status, line.body])).toEqual([
      ["m1", "published", "Fine"],
      ["m2", "removed", "Rejected"],
      ["m3", "removed", "Spam"],
      ["m4", "deleted", ""],
    ]);
    expect(warnings).toEqual([]);
  });

  test("warns when an OpenWeb export has no author name column, no status column, or an unknown status", () => {
    expect(
      openWeb(["m1,p1,Ada,Hi,1700000000"], "MessageID,PostID,DisplayName,Content,WrittenAt")
        .warnings,
    ).toEqual([expect.stringContaining("no status column")]);
    expect(
      openWeb(["m1,p1,Hi,1700000000,approved"], "MessageID,PostID,Content,WrittenAt,MessageStatus")
        .warnings,
    ).toEqual([expect.stringContaining("no author name column")]);
    const { lines, warnings } = openWeb(["m1,p1,Ada,Hi,1700000000,quarantined"]);
    expect(lines[0]?.status).toBe("published");
    expect(warnings).toEqual([expect.stringContaining('"quarantined"')]);
  });

  test("imports a comment with no text as a deleted placeholder that keeps its replies", () => {
    const conversion = openWeb(
      ["m1,p1,Ada,<p></p>,1700000000,approved", "m2,p1,Bo,Reply,1700000001,approved"],
      "MessageID,PostID,DisplayName,Content,WrittenAt,MessageStatus",
    );
    expect(conversion.empty).toBe(1);
    expect(conversion.lines[0]).toMatchObject({ id: "m1", status: "deleted", body: "" });
  });

  test("lists comments over 5,000 characters, cutting them only when asked", () => {
    // An emoji is two UTF-16 code units, as the API counts length; a cut never splits one.
    const long = `${"a".repeat(4_999)}😀tail`;
    const csv = [
      "MessageID,PostID,DisplayName,Content,WrittenAt,MessageStatus",
      `m1,p1,Ada,${long},1700000000,approved`,
    ].join("\n");
    const whole = convertOpenWeb(csv);
    expect(whole.tooLong).toEqual(["m1"]);
    expect(whole.lines[0]?.body).toBe(long);
    const cut = convertOpenWeb(csv, { truncate: true });
    expect(cut.tooLong).toEqual(["m1"]);
    expect(cut.lines[0]?.body).toBe("a".repeat(4_999));
  });

  test("keeps blocks apart, links' addresses and CalmLens test inputs when reading HTML", () => {
    const code = `<!calmlens-test ${"a".repeat(32)} ${"b".repeat(40)}>`;
    expect(
      htmlToText(
        `See <a href="https://example.test/guide">the guide</a>.<blockquote>Oil sparingly.</blockquote><ul><li>One</li><li>Two</li></ul>`,
      ),
    ).toBe("See the guide (https://example.test/guide).\n\nOil sparingly.\n\nOne\n\nTwo");
    expect(htmlToText(code)).toBe(code);
    expect(htmlToText(`<p>${code}</p>`)).toBe(code);
  });

  test("groups Disqus and OpenWeb comments without an ID or email by normalised guest name", () => {
    const disqusXml = `<?xml version="1.0" encoding="utf-8"?>
<disqus xmlns="http://disqus.com" xmlns:dsq="http://disqus.com/disqus-internals">
  <thread dsq:id="t1"><id>thread-1</id></thread>
  <post dsq:id="p10"><message><![CDATA[One]]></message><createdAt>2020-01-01T00:00:00Z</createdAt><author><name>Deleted User</name><isAnonymous>true</isAnonymous></author><thread dsq:id="t1"/></post>
  <post dsq:id="p11"><message><![CDATA[Two]]></message><createdAt>2020-01-02T00:00:00Z</createdAt><author><name>Deleted User</name><isAnonymous>true</isAnonymous></author><thread dsq:id="t1"/></post>
</disqus>`;
    const disqusLines = convertDisqus(disqusXml).lines;
    expect(disqusLines.map((entry) => entry.author.id)).toEqual([
      "disqus-guest:deleted user",
      "disqus-guest:deleted user",
    ]);

    const openWebLines = convertOpenWeb(
      [
        "MessageID,PostID,DisplayName,Email,Content,WrittenAt,MessageStatus",
        "m10,p1,Deleted User,,First,1700000000,approved",
        "m11,p1,Deleted User,not-an-email,Second,1700000001,approved",
        "m12,p1,Ada,ada@example.com,Third,1700000002,approved",
      ].join("\n"),
    ).lines;
    expect(openWebLines.map((entry) => entry.author)).toEqual([
      { id: "openweb-guest:deleted user", name: "Deleted User", email: null },
      { id: "openweb-guest:deleted user", name: "Deleted User", email: null },
      { name: "Ada", email: "ada@example.com" },
    ]);
  });
});
