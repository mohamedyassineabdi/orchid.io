import { EMOJIS, PALETTE, classes } from "./util";

export function Avatar({ color, emoji, size = 36, dim = false }: { color: string; emoji: string; size?: number; dim?: boolean }) {
  return (
    <span
      className={classes("avatar", dim && "avatar-dim")}
      style={{ background: color, width: size, height: size, fontSize: size * 0.55 }}
    >
      {emoji}
    </span>
  );
}

export function AvatarPicker({
  color,
  emoji,
  onChange,
}: {
  color: string;
  emoji: string;
  onChange: (v: { color?: string; emoji?: string }) => void;
}) {
  return (
    <div className="avatar-picker">
      <div className="picker-preview">
        <Avatar color={color} emoji={emoji} size={64} />
      </div>
      <div className="picker-section">
        <label className="label">Color</label>
        <div className="swatches">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              className={classes("swatch", c.toLowerCase() === color.toLowerCase() && "selected")}
              style={{ background: c }}
              onClick={() => onChange({ color: c })}
              aria-label={`Color ${c}`}
            />
          ))}
          <label className="swatch swatch-custom" title="Any color">
            <input type="color" value={color} onChange={(e) => onChange({ color: e.target.value })} />
            <span>+</span>
          </label>
        </div>
      </div>
      <div className="picker-section">
        <label className="label">Emoji</label>
        <div className="emoji-grid">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className={classes("emoji-btn", e === emoji && "selected")}
              onClick={() => onChange({ emoji: e })}
            >
              {e}
            </button>
          ))}
        </div>
        <input
          className="input emoji-input"
          placeholder="…or type/paste any emoji"
          maxLength={16}
          onChange={(ev) => {
            const v = ev.target.value.trim();
            if (v) onChange({ emoji: v });
          }}
        />
      </div>
    </div>
  );
}
