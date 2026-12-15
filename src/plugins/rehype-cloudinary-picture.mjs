import { fromHtml } from "hast-util-from-html";
import { getPictureData } from "../lib/cloudinary-core.mjs";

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
      throw new Error("Use explicit attributes on cloudinary-picture instead of a spread.");
    }
    let value = attribute.value ?? true;
    if (typeof value === "object") {
      const expression = value.data?.estree?.body?.[0]?.expression;
      if (expression?.type !== "Literal" || !["string", "number", "boolean"].includes(typeof expression.value)) {
        throw new Error(`Use a literal value for ${attribute.name} on cloudinary-picture.`);
      }
      value = expression.value;
    }
    properties[attribute.name] = value;
  }
  return properties;
}

function isCloudinaryImage(node) {
  const tag = node.tagName ?? node.name;
  if (tag === "cloudinary-picture") return true;
  if (tag !== "img") return false;
  const src = node.properties?.src ?? node.attributes?.find(attribute => attribute.name === "src")?.value;
  return typeof src === "string" && src.startsWith("cloudinary:");
}

function picture(properties, cloudName) {
  const src = properties.src || properties.publicid || properties.publicId;
  if (typeof properties.alt !== "string")
    throw new Error('Cloudinary images require alt text (use alt="" for decoration).');
  const options = { cloudName: properties["cloud-name"] || properties.cloudname || properties.cloudName || cloudName };
  for (const key of ["width", "height", "blur"]) {
    if (properties[key] !== undefined) options[key] = Number(properties[key]);
  }
  for (const key of ["sizes", "crop", "gravity"]) {
    if (properties[key]) options[key] = properties[key];
  }
  if (properties.widths) options.widths = String(properties.widths).split(",").map(Number);
  if (properties.grayscale !== undefined) options.grayscale = String(properties.grayscale) !== "false";
  const loading = properties.loading || "lazy";
  if (!["lazy", "eager"].includes(loading)) throw new Error("Image loading must be lazy or eager.");
  const fetchPriority = properties.fetchPriority ?? properties.fetchpriority;
  if (fetchPriority !== undefined && !["high", "low", "auto"].includes(fetchPriority)) {
    throw new Error("Image fetchpriority must be high, low, or auto.");
  }
  // Markdown URL destinations arrive percent-encoded. Plain public IDs are already literal.
  const publicId = typeof src === "string" && src.startsWith("cloudinary:") ? decodeURIComponent(src) : src;
  const data = getPictureData(publicId, { ...options, loading });
  const attributes = { ...data.img, alt: properties.alt, loading, decoding: "async" };
  if (fetchPriority !== undefined) attributes.fetchPriority = fetchPriority;
  const imageClass = properties.className ?? properties.class;
  if (imageClass) attributes.className = imageClass;
  if (properties.title) attributes.title = properties.title;
  return element("picture", { className: ["cloudinary-picture"] }, [
    ...data.sources.map((source) => element("source", source)),
    element("img", attributes),
  ]);
}

/** Supports ordinary ![alt](cloudinary:public-id) and an import-free custom HTML tag in .md and .mdx. */
export default function rehypeCloudinaryPicture({ cloudName } = {}) {
  return (tree, file) => {
    function walk(parent) {
      if (["pre", "code", "picture"].includes(parent.tagName ?? parent.name)) return;
      for (let index = 0; index < (parent.children?.length ?? 0); index++) {
        const node = parent.children[index];
        try {
          // Markdown can group the whole figure, including its caption, into one raw node.
          if (node.type === "raw" && /<cloudinary-picture\b|<img\b[^>]*\bsrc\s*=\s*["']?cloudinary:/i.test(node.value)) {
            const fragment = fromHtml(node.value, { fragment: true });
            walk(fragment);
            parent.children.splice(index, 1, ...fragment.children);
            index += fragment.children.length - 1;
          } else if (isCloudinaryImage(node)) {
            parent.children[index] = picture(propertiesOf(node), cloudName);
          } else {
            walk(node);
          }
        } catch (error) {
          file.fail(`Cloudinary picture: ${error.message}`, node);
        }
      }
    }
    walk(tree);
  };
}
