import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { renderToString } from "react-dom/server";
import { getRouter } from "./router";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const { LocalDatasetService } = load("../server/dataset/local-dataset.service.js");
const { DatasetService } = load("../server/dataset/dataset.module.js");
const local = new LocalDatasetService();

async function render(path: string) {
  const router = getRouter();
  router.update({
    scrollRestoration: false,
    context: router.options.context,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return renderToString(<RouterProvider router={router} />);
}

import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { Metadata, pages, origin, type Page } from "./seo";
import { lessons } from "./reading";
const summary = await new DatasetService({ isConfigured: false }, local).getSummary();
const counts = await Promise.all(
  [
    { task: 1, examModule: "academic" },
    { task: 1, examModule: "general" },
    { task: 2 },
    { task: 0 },
  ].map(async (filter) => (await local.listTopics(filter)).pagination.total),
);
if (!summary.prompts || counts.reduce((a, b) => a + b, 0) !== summary.prompts)
  throw Error("Invalid local categories");
console.log("Local prompts", summary.prompts, counts);
const catalog = lessons(counts);
const hubs: Record<string, Page> = {
  "/thu-vien-de": {
    title: "Thư viện đề IELTS Writing và tiếng Anh",
    description:
      summary.prompts +
      " đề luyện tập tổng hợp. Chọn một dạng bài để xem ví dụ, yêu cầu và mở bộ lọc đề tương ứng. Nguồn đề chưa được xác nhận là đề thi chính thức.",
  },
  "/hoc-writing": {
    title: "Cẩm nang luyện viết tiếng Anh",
    description:
      "Chọn một kỹ năng, đọc ví dụ rồi thử viết lại bằng ý của bạn. Đối chiếu bản sửa với bản đầu để tìm điểm cần luyện tiếp.",
  },
};
const all = { ...pages, ...hubs, ...catalog };
function Reading({ path, page }: { path: string; page: Page }) {
  const lesson = catalog[path];
  return (
    <div className="max-w-3xl mx-auto px-5 py-10 leading-relaxed">
      <nav aria-label="Đường dẫn" className="flex flex-wrap gap-3">
        <a className="underline" href="/">
          EasyWrite
        </a>{" "}
        / {page.title}
      </nav>
      <main className="my-10 space-y-6">
        <h1 className="font-serif text-4xl font-semibold">{page.title}</h1>
        <p>{page.description}</p>
        {lesson ? (
          <article className="space-y-6">
            <h2 className="font-serif text-3xl">Cách thực hành</h2>
            <ol className="list-decimal pl-6 space-y-4">
              {lesson.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <blockquote lang="en" className="border-l-4 border-primary bg-paper p-5">
              {lesson.example}
            </blockquote>
            <h2 className="font-serif text-2xl">{lesson.question}</h2>
            <p>{lesson.answer}</p>
            <a
              className="inline-flex rounded-md px-5 py-3 bg-primary text-primary-foreground"
              href={lesson.href}
            >
              {lesson.cta}
            </a>
          </article>
        ) : (
          Object.entries(catalog)
            .filter(
              ([key]) =>
                path === "/hoc-writing" || key.startsWith("/task-") || key === "/general-english",
            )
            .map(([key, item]) => (
              <section key={key}>
                <h2 className="font-serif text-2xl">
                  <a className="underline" href={key}>
                    {item.title}
                  </a>
                </h2>
                <p>{item.description}</p>
              </section>
            ))
        )}
      </main>
      <footer className="border-t pt-6 flex flex-wrap gap-5 underline">
        {Object.entries(hubs)
          .filter(([key]) => key !== path)
          .map(([key, item]) => (
            <a key={key} href={key}>
              {item.title}
            </a>
          ))}
        <a href="/policies#nguon-de">Nguồn đề và giấy phép</a>
      </footer>
    </div>
  );
}
const shell = readFileSync("dist/client/index.html", "utf8");
rmSync("dist/pages", { force: true, recursive: true });
mkdirSync("dist/pages");
for (const [path, page] of Object.entries(all)) {
  const interactive = !!pages[path];
  const content = interactive
    ? await render(path)
    : renderToStaticMarkup(<Reading path={path} page={page} />);
  const head = renderToStaticMarkup(<Metadata path={path} page={page} />).replace(
    /<(title|meta|link|script)\b/g,
    '<$1 data-seo=""',
  );
  const html = (
    interactive
      ? shell
      : shell.replace(/<script type="module".*?<\/script>|<link rel="modulepreload"[^>]*>/g, "")
  )
    .replace(/<title>EasyWrite<\/title>\s*<meta name="robots"[^>]*>/, () => head)
    .replace(
      /<div id="root">[\s\S]*<\/div>\s*<\/body>/,
      () => '<div id="root" data-static="">' + content + "</div></body>",
    );
  if (
    html.match(/<h1\b/g)?.length !== 1 ||
    !html.includes('rel="canonical"') ||
    html.includes('content="noindex"')
  )
    throw Error("Invalid page " + path);
  writeFileSync("dist/pages/" + (path.slice(1).replaceAll("/", "__") || "index") + ".html", html);
}
writeFileSync(
  "dist/client/sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    Object.keys(all)
      .map((path) => "<url><loc>" + origin + path + "</loc></url>")
      .join("") +
    "</urlset>",
);
