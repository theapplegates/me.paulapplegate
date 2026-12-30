import { fromHtml } from "hast-util-from-html";
import { getPictureData } from "../lib/images.mjs";

const element = (tagName, properties, children = []) => ({
  type: "element",
  tagName,
  properties,
  children,
});

/** MDX represents the custom tag as an mdxJsx* node with an attributes array. */
function propertiesOf(node) {
  if (node.type === "element") return node.properties;
  const properties = {};
  for (const attribute of node.attributes ?? []) {
    if (attribute.type !== "mdxJsxAttribute") {
      throw new Error("Use explicit attributes on jimp-picture instead of a spread.");
    }
    let value = attribute.value ?? true;
    if (typeof value === "object") {
      const expression = value.data?.estree?.body?.[0]?.expression;
      if (expression?.type !== "Literal" || !["string", "number", "boolean"].includes(typeof expression.value)) {
        throw new Error(`Use a literal value for ${attribute.name} on jimp-picture.`);
      }
      value = expression.value;
    }
    properties[attribute.name] = value;
  }
  return properties;
}

function isJimpImage(node) {
  const tag = node.tagName ?? node.name;
  if (tag === "jimp-picture") return true;
  if (tag !== "img") return false;
  const src = node.properties?.src ?? node.attributes?.find(attribute => attribute.name === "src")?.value;
  return typeof src === "string" && src.startsWith("jimp:");
}

function picture(properties) {
  const src = properties.src;
  if (typeof properties.alt !== "string")
    throw new Error('Jimp images require alt text (use alt="" for decoration).');
  const loading = properties.loading || "lazy";
  if (!["lazy", "eager"].includes(loading)) throw new Error("Image loading must be lazy or eager.");
  const fetchPriority = properties.fetchPriority ?? properties.fetchpriority;
  if (fetchPriority !== undefined && !["high", "low", "auto"].includes(fetchPriority)) {
    throw new Error("Image fetchpriority must be high, low, or auto.");
  }
  // Markdown URL destinations arrive percent-encoded. Plain keys are already literal.
  const key = typeof src === "string" && src.startsWith("jimp:") ? decodeURIComponent(src.slice(5)) : src;
  const data = getPictureData(key, { sizes: properties.sizes, loading });
  const attributes = { ...data.img, alt: properties.alt, loading, decoding: "async" };
  if (fetchPriority !== undefined) attributes.fetchPriority = fetchPriority;
  const imageClass = properties.className ?? properties.class;
  if (imageClass) attributes.className = imageClass;
  if (properties.title) attributes.title = properties.title;
  return element("picture", { className: ["jimp-picture"] }, [
    ...data.sources.map((source) => element("source", source)),
    element("img", attributes),
  ]);
}

// Markdown leaves destinations with literal spaces as text. Recover only
// those Ladder images, after parsing, so code samples and other URLs stay intact.
function spacedPictures(node, file) {
  const text = node.value;
  // Smart punctuation can change quotes and double hyphens in text nodes.
  // Read the filename from the source, but keep surrounding formatted prose.
  const source = node.position
    ? String(file).slice(node.position.start.offset, node.position.end.offset)
    : text;
  const pattern = /!\[([^\]\r\n]*)\]\(jimp:([^)\r\n]+)\)/g;
  const originals = [...source.matchAll(pattern)];
  const nodes = [];
  let start = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const original = originals[index++];
    if (original && source[original.index - 1] === "\\") continue;
    const destination = original?.[2] ?? match[2];
    const parts = /^([a-zA-Z0-9_%-]+(?: +[a-zA-Z0-9_%-]+)+)(?: +(?:"([^"]*)"|'([^']*)'))?$/.exec(destination);
    if (!parts) continue;
    if (match.index > start) nodes.push({ type: "text", value: text.slice(start, match.index) });
    nodes.push(picture({ alt: match[1], src: parts[1], title: parts[2] ?? parts[3] }));
    start = match.index + match[0].length;
  }
  if (start && start < text.length) nodes.push({ type: "text", value: text.slice(start) });
  return nodes;
}

/** Supports ordinary ![alt](jimp:photo-key) and an import-free custom HTML tag in .md and .mdx. */
export default function rehypeJimpPicture() {
  return (tree, file) => {
    function walk(parent) {
      if (["pre", "code", "picture"].includes(parent.tagName ?? parent.name)) return;
      for (let index = 0; index < (parent.children?.length ?? 0); index++) {
        const node = parent.children[index];
        try {
          // Markdown can group the whole figure, including its caption, into one raw node.
          if (node.type === "raw" && /<jimp-picture\b|<img\b[^>]*\bsrc\s*=\s*["']?jimp:/i.test(node.value)) {
            const fragment = fromHtml(node.value, { fragment: true });
            walk(fragment);
            parent.children.splice(index, 1, ...fragment.children);
            index += fragment.children.length - 1;
          } else if (node.type === "text" && node.value.includes("](jimp:")) {
            const nodes = spacedPictures(node, file);
            if (nodes.length) {
              parent.children.splice(index, 1, ...nodes);
              index += nodes.length - 1;
            }
          } else if (isJimpImage(node)) {
            parent.children[index] = picture(propertiesOf(node));
          } else {
            walk(node);
          }
        } catch (error) {
          file.fail(`Jimp picture: ${error.message}`, node);
        }
      }
    }
    walk(tree);
  };
}
