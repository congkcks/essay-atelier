export const origin = "https://easywrite.io.vn";
export type Page = { title: string; description: string; article?: boolean };
export const pages: Record<string, Page> = {
  "/": {
    title: "EasyWrite — Chấm IELTS Writing bằng AI & Luyện viết tiếng Anh",
    description:
      "Luyện viết tiếng Anh và IELTS Writing cùng EasyWrite. Xem đề và viết thử miễn phí. Nhận điểm AI ước lượng, sửa lỗi ngữ pháp và cải thiện từ vựng theo hạn mức.",
  },
  "/privacy": {
    title: "Chính sách bảo mật | EasyWrite",
    description:
      "Cách EasyWrite xử lý thông tin tài khoản, bài viết, phiên đăng nhập và quyền riêng tư của bạn.",
  },
  "/terms": {
    title: "Điều khoản sử dụng | EasyWrite",
    description:
      "Tìm hiểu trách nhiệm khi sử dụng EasyWrite, giới hạn của phản hồi AI và quy định về nội dung bài viết.",
  },
  "/policies": {
    title: "Nguồn đề và chính sách sử dụng | EasyWrite",
    description:
      "Tra cứu nguồn dữ liệu luyện viết, giấy phép, cách sử dụng bài mẫu và các chính sách của EasyWrite.",
  },
};
export function Metadata({ path, page = pages[path] }: { path: string; page?: Page }) {
  if (!page)
    return (
      <>
        <title>EasyWrite</title>
        <meta name="robots" content="noindex" />
      </>
    );
  const { title, description, article } = page;
  const url = origin + path,
    image = origin + "/easywrite-social.png";
  const common = { name: title, url, description, inLanguage: "vi" };
  const graph =
    path === "/"
      ? [
          { "@type": "WebSite", ...common, name: "EasyWrite" },
          {
            "@type": "WebApplication",
            ...common,
            name: "EasyWrite",
            applicationCategory: "EducationalApplication",
            operatingSystem: "Web",
            image,
            logo: origin + "/easywrite-512.png",
          },
        ]
      : [
          {
            "@type": article ? "Article" : "WebPage",
            ...common,
            ...(article ? { headline: title } : {}),
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: ["EasyWrite", title].map((name, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name,
              item: i ? url : origin + "/",
            })),
          },
        ];
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <meta property="og:type" content={article ? "article" : "website"} />
      <meta property="og:site_name" content="EasyWrite" />
      <meta property="og:locale" content="vi_VN" />
      <meta property="og:url" content={url} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:image" content={image} />
      <meta property="og:image:width" content="1200" />
      <meta property="og:image:height" content="630" />
      <meta property="og:image:alt" content="EasyWrite · Ví dụ chấm bài và sửa lỗi ngữ pháp" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={image} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll(
            "<",
            "\\u003c",
          ),
        }}
      />
    </>
  );
}
