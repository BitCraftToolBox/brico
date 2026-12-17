import {BuildingDesc, PathfindingDesc} from "@bctb/bindings/region/types";
import {createAssetResolver, rarityOrdinal} from "@bctb/ui";
import {Accessor, createMemo} from "solid-js";


/**
 * Tailwind border class for a rarity's color (`@bctb/ui/theme.css`). Spelled out per rarity so
 * Tailwind's source scan finds every class.
 */
export function rarityBorderClass(tag: string | undefined): string {
    switch (rarityOrdinal(tag)) {
        case 6:
            return "border-rarity-6";
        case 5:
            return "border-rarity-5";
        case 4:
            return "border-rarity-4";
        case 3:
            return "border-rarity-3";
        case 2:
            return "border-rarity-2";
        case 1:
            return "border-rarity-1";
        default:
            return "border-rarity-0";
    }
}

// `import.meta.env?.` (rather than `.`) so this module can also be imported outside Vite — the
// scripts in scripts/i18n/ pull it in via tsx, where `import.meta.env` is undefined.
export const ASSET_CDN_BASE = import.meta.env?.VITE_SPRITE_CDN_BASE ?? "https://cdn.brico.app";

/** Sprite, frame and badge URLs on the asset CDN; an empty sprite path gives the bundled Unknown sprite. */
export const assets = createAssetResolver({base: ASSET_CDN_BASE, unknown: "/assets/Unknown.webp"});

export function getBuildingTier(building: BuildingDesc) {
    return Math.max(...building.functions.map(func => func.level), ...[0]);
}

export function checkStepHeight(pathfinding: Accessor<PathfindingDesc | undefined>) {
    const maxStepUp = createMemo(() => {
        const p = pathfinding();
        if (!p?.climbUpOptions?.length) return undefined;
        return Math.max(...p.climbUpOptions.map(o => o.maxElevationDifference));
    });

    const maxStepDown = createMemo(() => {
        const p = pathfinding();
        if (!p?.climbDownOptions?.length) return undefined;
        return Math.min(...p.climbDownOptions.map(o => o.maxElevationDifference));
    });

    const stepIsSymmetric = createMemo(() => {
        const up = maxStepUp();
        const down = maxStepDown();
        return up !== undefined && down !== undefined && up === -down;
    })

    const labels = createMemo(() => {
        return [
            {label: stepIsSymmetric() ? "Step Height" : "Step Up", value: maxStepUp()},
            ...(!stepIsSymmetric ? [{label: "Step Down", value: maxStepDown()}] : []),
        ]
    })

    return {
        maxStepUp,
        maxStepDown,
        stepIsSymmetric,
        labels
    }
}