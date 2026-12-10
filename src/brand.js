// How this server presents itself: name, description, website and icon. Chat apps may show these in their connector lists.
// The icon is assets/logo.svg (a test keeps the two in step) so the same picture works on every surface.
export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="MCP for Snapchat Ads">
  <rect width="512" height="512" rx="112" fill="#232f78"/>
  <g fill="#fff"><rect x="106" y="280" width="60" height="100" rx="14"/><rect x="196" y="210" width="60" height="170" rx="14"/><rect x="286" y="140" width="60" height="240" rx="14"/></g>
  <circle cx="351" cy="166" r="76" fill="#4cc68c"/>
  <path d="M314 168l28 28 46-54" fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
export const LOGO_DATA_URI = `data:image/svg+xml;base64,${typeof Buffer !== "undefined" ? Buffer.from(LOGO_SVG).toString("base64") : btoa(LOGO_SVG)}`;
export const WEBSITE = "https://github.com/Usame794/snapchat-ads-mcp";
export const BRAND = {
  title: "MCP for Snapchat Ads",
  description: "Run and review Snapchat ad campaigns with an AI assistant. Everything created starts paused; every change is previewed, checked against your spending limits, and needs approval.",
  websiteUrl: WEBSITE,
  icons: [{ src: LOGO_DATA_URI, mimeType: "image/svg+xml", sizes: ["any"] }],
};
