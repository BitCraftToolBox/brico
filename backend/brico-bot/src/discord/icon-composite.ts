/**
 * icon-composite.ts — renders an item/cargo's game-styled icon (tier background + sprite + rarity
 * frame, as `GameIcon.tsx` draws it) into one `.webp` with `sharp`, cached in memory for the life
 * of the process (CDN assets and final icons alike).
 */
import {createAssetResolver, type IconShape, rarityFrameSlug, shapeSize, tierColor} from "@bctb/ui";
import sharp from "sharp";

import type {IconKind, ItemIconFacts} from "../game-data/item-icons.ts";

const SHAPE_OF: Record<IconKind, IconShape> = {item: "tall", cargo: "wide"};

/** Side of the square output image; the composite is scaled to fit and centered on transparent padding, since Discord's `Thumbnail` is square. */
const CANVAS_SIZE = 128;

async function fetchBuffer(url: string): Promise<Buffer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`asset fetch failed (${res.status}): ${url}`);
    return Buffer.from(await res.arrayBuffer());
}

/** Keyed async memoizer; failures are evicted so the next request retries. */
function memoize<V>(): (key: string, compute: () => Promise<V>) => Promise<V> {
    const cache = new Map<string, Promise<V>>();
    return (key, compute) => {
        let entry = cache.get(key);
        if (!entry) {
            entry = compute().catch(cause => {
                cache.delete(key);
                throw cause;
            });
            cache.set(key, entry);
        }
        return entry;
    };
}

export interface IconRenderer {
    /** Renders (or returns the cached render of) one item/cargo's icon as a `.webp` buffer. */
    render(kind: IconKind, id: number, facts: ItemIconFacts): Promise<Buffer>;
}

export function createIconRenderer(assetCdnBase: string): IconRenderer {
    const assets = createAssetResolver({base: assetCdnBase});
    const sprite = memoize<Buffer>();
    const frame = memoize<Buffer>();
    const composite = memoize<Buffer>();

    // Always the dark theme, at the large size.
    async function renderComposite(kind: IconKind, facts: ItemIconFacts): Promise<Buffer> {
        const shape = SHAPE_OF[kind];
        const raritySlug = rarityFrameSlug(facts.rarityTag);
        const {container, sprite: iconBox} = shapeSize(shape, "large");
        const left = Math.round((container.width - iconBox.width) / 2);
        const top = Math.round((container.height - iconBox.height) / 2);

        const [spriteRaw, frameRaw] = await Promise.all([
            sprite(facts.iconAssetName, () => fetchBuffer(assets.sprite(facts.iconAssetName))),
            frame(`${shape}:${raritySlug}`, () => fetchBuffer(assets.frame(shape, facts.rarityTag, "dark"))),
        ]);

        // Sprite letterboxed into its box (`object-contain`) with the tier color behind it (`dest-over`).
        const spriteLayer = await sharp(spriteRaw)
            .resize(iconBox.width, iconBox.height, {fit: "contain", background: {r: 0, g: 0, b: 0, alpha: 0}})
            .composite([{
                input: {create: {width: iconBox.width, height: iconBox.height, channels: 4, background: tierColor(facts.tier, "dark")}},
                blend: "dest-over",
            }])
            .png()
            .toBuffer();

        // Frame stretched to fill the container (`object-fill`); its cutout reveals the sprite.
        const frameLayer = await sharp(frameRaw)
            .resize(container.width, container.height, {fit: "fill"})
            .toBuffer();

        const containerImage = await sharp({create: {width: container.width, height: container.height, channels: 4, background: {r: 0, g: 0, b: 0, alpha: 0}}})
            .composite([
                {input: spriteLayer, left, top},
                {input: frameLayer, left: 0, top: 0},
            ])
            .png()
            .toBuffer();

        // Fit the (non-square) container, uncropped, into a square canvas, since Discord thumbnails are square.
        return sharp(containerImage)
            .resize(CANVAS_SIZE, CANVAS_SIZE, {fit: "contain", background: {r: 0, g: 0, b: 0, alpha: 0}})
            .webp()
            .toBuffer();
    }

    return {
        render(kind, id, facts) {
            const raritySlug = rarityFrameSlug(facts.rarityTag);
            return composite(`${kind}:${id}:${facts.tier}:${raritySlug}`, () => renderComposite(kind, facts));
        },
    };
}
