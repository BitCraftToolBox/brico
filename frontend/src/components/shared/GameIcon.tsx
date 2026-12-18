/**
 * GameIcon — Unified icon component for all game object types.
 * Replaces the duplicated ItemIcon, BuildingIcon, ResourceIcon patterns
 * with a single configurable component.
 */

import {BuildingDesc, CargoDesc, CollectibleDesc, EnemyDesc, ItemDesc, ItemListDesc, PlaceableDesc, Rarity, ResourceDesc, SkillDesc} from "@bctb/bindings/region/types";
import {type IconShape, shapeSize} from "@bctb/ui";
import {IconFrame, TierBadge} from "@bctb/ui/solid";
import {useColorMode} from "@kobalte/core";
import {msg} from "@lingui/core/macro";
import {A, useNavigate} from "@solidjs/router";
import {Component, ComponentProps, createSignal, JSX, Show, splitProps} from "solid-js";
import {FontIcon} from "~/components/icons/font-icons";
import {Tooltip, TooltipContent, TooltipTrigger} from "~/components/ui/tooltip";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {assets, getBuildingTier, rarityBorderClass} from "~/lib/bitcraft-utils";
import {rarityLabel} from "~/lib/game-strings";
import {gameText, useLabel} from "~/lib/labels";
import {getItemListOwner, getItemListSources, ItemListOwner, ItemListSource} from "~/lib/relations";
import {useSettings} from "~/lib/settings";
import {cn} from "~/lib/utils";

// The frame graphic and the sprite don't quite fit in-game; `SHAPES` (`@bctb/ui`) sizes containers to close the gaps.

// ─── Props ──────────────────────────────────────────────────────

export type GameIconProps = Omit<ComponentProps<"div">, "children" | "style"> & {
    style?: JSX.CSSProperties;
    /** Display name (used in tooltip) */
    name: string;
    /** Sprite path (`icon_asset_name`, resolved by `assets.sprite`), or an app path starting with `/` */
    iconAsset: string;
    /** Shape of the icon container */
    shape: IconShape;
    /** Whether to render at small size (default: true) */
    small?: boolean;
    /** Tier value for background color */
    tier?: number;
    /** Rarity value for border color */
    rarity?: Rarity;
    /** Navigation route when clicked */
    href?: string;
    /** Disable click/tooltip interaction */
    noInteract?: boolean;
    /** Tooltip content override */
    tooltipContent?: JSX.Element;
    /** Quantity for asset URL variants (e.g. hex coin) */
    quantity?: number;
    /**
     * When set, clicking the icon navigates to the href with a query-string appended.
     * - string: always appended as `?<clickParams>` on left-click.
     * - [string, string]: first element on left-click, second on right-click (context menu).
     * Ctrl/Meta/Shift clicks pass through to the browser normally.
     */
    clickParams?: string | [string, string];
    showFallbackText?: boolean;
    alwaysLabel?: boolean
};

type TierIconProps = {
    tier: number,
    class?: string,
}

// ─── Component ──────────────────────────────────────────────────

export const TierIcon: Component<TierIconProps> = (props) => {
    const label = useLabel();
    // "Tier {0}" is one of the game's own strings, placeholder and all — see `interpolate` in `@bctb/i18n`.
    const tierTitle = () => label(gameText(props.tier === -1 ? msg`Untiered` : msg`Tier ${props.tier}`));
    return <TierBadge tier={props.tier} title={tierTitle()} class={props.class} numberClass="text-foreground"/>;
}

type SkillBannerProps = Omit<ComponentProps<"div">, "children"> & {
    skill: SkillDesc;
};

const SKILL_BANNER_COLORS: Partial<Record<number, string>> = {
    2: "#3f764d", // Forestry
    3: "#7b5547", // Carpentry
    4: "#aa74a2", // Masonry
    5: "#56658c", // Mining
    6: "#636a6b", // Smithing
    7: "#7e597e", // Scholar
    8: "#bb5d4d", // Leatherworking
    9: "#bd7141", // Hunting
    10: "#474c7b", // Tailoring
    11: "#efae31", // Farming
    12: "#58a296", // Fishing
    13: "#c04a39", // Cooking
    14: "#83b063", // Foraging
    // 15 Construction
    // 17 Taming
    // 18 Slayer
    // 19 Merchanting
    // 21 Sailing
};

const SKILL_BANNER_SRC = assets.ui("Banners/skill-banner");
const SKILL_BANNER_OUTLINE_SRC = assets.ui("Banners/skill-banner-outline");

/**
 * Composed skill banner visual: tinted banner (bottom) + outline frame (mid) + skill FontIcon (top).
 * Both banner layers are 156x212 source assets; pass a sizing class (e.g. `class="w-10"`) to shrink
 * the whole component while preserving that aspect ratio.
 */
export const SkillBanner: Component<SkillBannerProps> = (props) => {
    const [local, others] = splitProps(props, ["class", "skill"]);
    const color = () => SKILL_BANNER_COLORS[local.skill.id];

    return (
        <div class={cn("relative inline-block shrink-0 isolate aspect-156/212", local.class)} {...others}>
            <img
                src={SKILL_BANNER_SRC}
                alt=""
                aria-hidden="true"
                class="absolute inset-0 w-full h-full object-contain"
            />
            {/* Tint: multiplied over the grayscale banner rather than filtered to maintain texture */}
            <Show when={color()}>
                <div
                    class="absolute inset-0 w-full h-full mix-blend-multiply"
                    style={{
                        "background-color": color(),
                        /* what the hell opera it's 2026 get it together */
                        "-webkit-mask-image": `url('${SKILL_BANNER_SRC}')`,
                        "mask-image": `url('${SKILL_BANNER_SRC}')`,
                        "-webkit-mask-size": "contain",
                        "mask-size": "contain",
                        "-webkit-mask-repeat": "no-repeat",
                        "mask-repeat": "no-repeat",
                        "-webkit-mask-position": "center",
                        "mask-position": "center",
                    }}
                />
            </Show>
            <img
                src={SKILL_BANNER_OUTLINE_SRC}
                alt=""
                aria-hidden="true"
                class="absolute inset-0 w-full h-full object-contain"
            />
            <FontIcon
                codepoint={local.skill.iconAssetName}
                class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-2/3"
                color={color() ? "white" : undefined}
            />
        </div>
    );
};

export const GameIcon: Component<GameIconProps> = (props) => {
    const [local, others] = splitProps(props, [
        "class", "name", "iconAsset", "shape", "small", "tier", "rarity",
        "href", "noInteract", "tooltipContent", "quantity", "clickParams",
        "showFallbackText", "alwaysLabel"
    ]);

    const small = () => local.small ?? true;
    const noInteract = () => local.noInteract ?? false;
    const {colorMode} = useColorMode();
    const navigate = useNavigate();

    const size = () => small() ? "small" : "large";
    const borderColor = () => local.rarity ? rarityBorderClass(local.rarity.tag) : "";
    const path = () => local.iconAsset.startsWith("/") ? local.iconAsset : assets.sprite(local.iconAsset, local.quantity);
    const frameSrc = () => assets.frame(local.shape, local.rarity?.tag, colorMode() === "dark" ? "dark" : "light");

    const defaultTooltip = () => (
        <div class={"flex flex-row items-center"}>
            {local.name}
            <Show when={local.tier !== undefined}>
                <TierIcon tier={local.tier!} class={"ml-1"}/>
            </Show>
            <Show when={local.rarity}>
                , {rarityLabel(local.rarity!.tag)}
            </Show>
        </div>
    );

    const handleClick = (e: MouseEvent) => {
        if (!local.clickParams || !local.href) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // let browser handle modifier clicks
        e.preventDefault();
        const param = Array.isArray(local.clickParams) ? local.clickParams[0] : local.clickParams;
        navigate(`${local.href}?${param}`);
    };

    const handleContextMenu = (e: MouseEvent) => {
        if (!local.clickParams || !local.href) return;
        if (!Array.isArray(local.clickParams)) return;
        e.preventDefault();
        navigate(`${local.href}?${local.clickParams[1]}`);
    };

    const [iconFailed, setIconFailed] = createSignal(false);

    const iconDiv = () => (
        <IconFrame
            sprite={path()}
            frame={frameSrc()}
            shape={local.shape}
            size={size()}
            tier={local.tier}
            alt={local.name}
            fallbackSprite="/assets/Unknown.webp"
            onSpriteError={() => setIconFailed(true)}
            class={cn("mx-1", local.class)}
            {...others}
        />
    );

    return (
        <Tooltip disabled={noInteract()} openOnTouchStart>
            <div class="flex flex-col items-center">
                <Show when={local.href && !noInteract()}
                      fallback={<TooltipTrigger as={"span"}>{iconDiv()}</TooltipTrigger>}
                >
                    <TooltipTrigger
                        as={A} href={local.href ?? "#"} class={"cursor-pointer"}
                        onClick={handleClick}
                        onContextMenu={handleContextMenu}
                    >
                        {iconDiv()}
                    </TooltipTrigger>
                </Show>
                <Show when={props.alwaysLabel || (props.showFallbackText && iconFailed())}>
                    <div class="text-muted-foreground text-xs text-center" style={{width: `${shapeSize(local.shape, size()).sprite.width}px`}}>{local.name}</div>
                </Show>
            </div>
            <TooltipContent class={cn("max-w-[90svw]", borderColor() ? `border ${borderColor()}` : "")}>
                {local.tooltipContent ?? defaultTooltip()}
            </TooltipContent>
        </Tooltip>
    );
};

// ─── Convenience Wrappers ───────────────────────────────────────
// These provide typed, domain-specific interfaces while delegating to GameIcon.


type ItemIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    item: ItemDesc;
};

const HATS = ["soldier", "pyro", "sniper", "demoman", "scout", "medic", "heavy", "engineer", "spy"];
export const ItemIcon: Component<ItemIconProps> = (props) => {
    const [local, others] = splitProps(props, ["item"]);
    const { tf2Mode } = useSettings();
    const hatIcon = () => {
        if (tf2Mode()) {
            const eq = BitCraftTables.EquipmentDesc.indexedBy("itemId")().get(props.item.id);
            if (eq && eq.slots.some(s => s.tag === "HeadClothing")) {
                return `/assets/Hats/${HATS[Math.floor(Math.random() * HATS.length)]}.webp`;
            }
        }
        return undefined;
    }
    const asset = () => hatIcon() ?? local.item.iconAssetName;

    return (
        <GameIcon
            name={local.item.name}
            iconAsset={asset()}
            tier={local.item.tier}
            rarity={local.item.rarity}
            href={`/database/item/${local.item.id}`}
            shape="tall"
            clickParams={["detail=crafts-from", "detail=crafts-into"]}
            {...others}
        />
    );
};

type CargoIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    cargo: CargoDesc;
};

export const CargoIcon: Component<CargoIconProps> = (props) => {
    const [local, others] = splitProps(props, ["cargo"]);

    return (
        <GameIcon
            name={local.cargo.name}
            iconAsset={local.cargo.iconAssetName}
            tier={local.cargo.tier}
            rarity={local.cargo.rarity}
            href={`/database/cargo/${local.cargo.id}`}
            shape="wide"
            clickParams={["detail=crafts-from", "detail=crafts-into"]}
            {...others}
        />
    )
};

type BuildingIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "href" | "shape"> & {
    building: BuildingDesc;
};

export const BuildingIcon: Component<BuildingIconProps> = (props) => {
    const [local, others] = splitProps(props, ["building"]);

    return (
        <GameIcon
            name={local.building.name}
            iconAsset={local.building.iconAssetName}
            tier={getBuildingTier(local.building)}
            href={`/database/building/${local.building.id}`}
            shape="square"
            {...others}
        />
    );
};

type ResourceIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    res: ResourceDesc;
};

export const ResourceIcon: Component<ResourceIconProps> = (props) => {
    const [local, others] = splitProps(props, ["res"]);

    return (
        <GameIcon
            name={local.res.name}
            iconAsset={local.res.iconAssetName}
            tier={local.res.tier}
            rarity={local.res.rarity}
            href={`/database/resource/${local.res.id}`}
            shape="square"
            {...others}
        />
    );
};

type EnemyIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    enemy: EnemyDesc;
};

export const EnemyIcon: Component<EnemyIconProps> = (props) => {
    const [local, others] = splitProps(props, ["enemy"]);
    return (
        <GameIcon
            name={local.enemy.name}
            iconAsset={local.enemy.iconAddress}
            tier={local.enemy.tier}
            rarity={local.enemy.rarity}
            href={`/database/creature/${local.enemy.enemyType}`}
            shape="square"
            {...others}
        />
    );
};

type CollectibleIconProps = Omit<GameIconProps, "name" | "iconAsset" | "rarity" | "href" | "shape"> & {
    collectible: CollectibleDesc;
};

export const CollectibleIcon: Component<CollectibleIconProps> = (props) => {
    const [local, others] = splitProps(props, ["collectible"]);
    return (
        <GameIcon
            name={local.collectible.name}
            iconAsset={local.collectible.iconAssetName}
            rarity={local.collectible.collectibleRarity}
            href={`/database/collectible/${local.collectible.id}`}
            shape="square"
            {...others}
        />
    )
};

type PlaceableIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    placeable: PlaceableDesc;
};

export const PlaceableIcon: Component<PlaceableIconProps> = (props) => {
    const [local, others] = splitProps(props, ["placeable"]);
    return (
        <GameIcon
            name={local.placeable.name}
            iconAsset={local.placeable.iconAssetName}
            tier={local.placeable.tier}
            rarity={local.placeable.rarity}
            href={`/database/placeable/${local.placeable.id}`}
            shape="square"
            {...others}
        />
    );
};

type ItemListSourceIconProps = Omit<GameIconProps, "name" | "iconAsset" | "tier" | "rarity" | "href" | "shape"> & {
    list: ItemListDesc;
    /** Icon for this specific source instead of the list's owner. */
    source?: ItemListSource;
}

/** Icon of the list's owner, or of `source` when given. Empty if the owner is ambiguous. */
export const ItemListSourceIcon: Component<ItemListSourceIconProps> = (props) => {
    const [local, others] = splitProps(props, ["list", "source"]);

    const owner = (): ItemListOwner | undefined => {
        const s = local.source;
        if (!s) return getItemListOwner(getItemListSources(local.list));
        if (s.type === "Item") return s;
        return s.enemy ? {type: "Enemy", enemy: s.enemy} : undefined;
    };
    const item = () => {
        const o = owner();
        return o?.type === "Item" ? o.item : undefined;
    };
    const enemy = () => {
        const o = owner();
        return o?.type === "Enemy" ? o.enemy : undefined;
    };
    return (
        <>
            <Show when={item()}>{i => <ItemIcon item={i()} {...others} />}</Show>
            <Show when={enemy()}>{e => <EnemyIcon enemy={e()} {...others} />}</Show>
        </>
    );
}
