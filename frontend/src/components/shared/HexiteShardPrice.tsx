import {assets} from "~/lib/bitcraft-utils";

/** A hexite amount followed by the hexite shard icon. */
export function HexiteShardPrice(props: { amount: number }) {
    return (
        <span class="icon-text gap-1">
            {props.amount}
            <img src={assets.sprite("UI/hexite-shard")} class="size-4" alt="Hexite"/>
        </span>
    );
}
