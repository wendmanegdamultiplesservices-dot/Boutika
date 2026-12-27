import { describe, expect, it } from "vitest";

import { detectImageMime, parseDataUrl } from "@/server/media";

/** Petites images valides, générées à la main (signatures réelles). */
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const WEBP_HEADER = Buffer.from("RIFF\x00\x00\x00\x00WEBP", "binary");

describe("détection du format d'image", () => {
  it("reconnaît PNG, JPEG et WebP", () => {
    expect(detectImageMime(PNG_HEADER)).toBe("image/png");
    expect(detectImageMime(JPEG_HEADER)).toBe("image/jpeg");
    expect(detectImageMime(WEBP_HEADER)).toBe("image/webp");
  });

  it("refuse un fichier qui n'est pas une image", () => {
    expect(detectImageMime(Buffer.from("<?php echo 'salut'; ?>"))).toBeNull();
    expect(detectImageMime(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageMime(Buffer.alloc(0))).toBeNull();
  });
});

describe("décodage des data URL", () => {
  it("accepte une data URL WebP valide", () => {
    const dataUrl = `data:image/webp;base64,${WEBP_HEADER.toString("base64")}`;
    const parsed = parseDataUrl(dataUrl);
    expect(parsed?.mime).toBe("image/webp");
    expect(parsed?.buffer.length).toBe(WEBP_HEADER.length);
  });

  it("refuse un type MIME non autorisé", () => {
    expect(parseDataUrl(`data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`)).toBeNull();
    expect(parseDataUrl(`data:text/html;base64,${Buffer.from("x").toString("base64")}`)).toBeNull();
  });

  it("refuse une chaîne qui n'est pas une data URL", () => {
    expect(parseDataUrl("https://exemple.com/photo.jpg")).toBeNull();
    expect(parseDataUrl("pas-une-image")).toBeNull();
  });
});
