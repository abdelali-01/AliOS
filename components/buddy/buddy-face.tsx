/*
 * The buddy's drawing: the logo face with every expression it can make.
 * Which parts show is CSS (app/globals.css, "buddy"), driven by data-eyes,
 * data-mouth and data-extra on the <svg>; lids and gaze are CSS variables.
 * Reference: brand/illustrations/buddy-friend.html.
 */

export type EyeKind = "open" | "happy" | "closed" | "wink" | "dizzy" | "stars" | "dots";
export type MouthKind = "smile" | "big" | "flat" | "wavy" | "o" | "tiny" | "yawn";
export type ExtraKind = "none" | "blush" | "grump" | "puzzled" | "hands" | "zz";

const TILE =
  "M128 16C224.32 16 240 31.68 240 128C240 224.32 224.32 240 128 240C31.68 240 16 224.32 16 128C16 31.68 31.68 16 128 16Z";
const SPIRAL = (cx: number) => `M${cx} 94m-16 0a16 16 0 1 0 32 0a10 10 0 1 0 -20 0a4 4 0 1 0 8 0`;
const STAR = (cx: number) => `M${cx} 78l6 14 15 1-12 9 4 15-13-8-13 8 4-15-12-9 15-1z`;

function Hand({ tx, rot }: { tx: number; rot: number }) {
  return (
    <g transform={`translate(${tx} 0) rotate(${rot} 0 150)`}>
      <rect x={-34} y={62} width={68} height={96} rx={30} className="bf-hand" />
      <path d="M-14 66V96M4 64V96M20 68V96" className="bf-finger" />
    </g>
  );
}

export function BuddyFace({
  eyes = "open",
  mouth = "smile",
  extra = "none",
}: {
  eyes?: EyeKind;
  mouth?: MouthKind;
  extra?: ExtraKind;
}) {
  return (
    <svg className="buddy-face" data-eyes={eyes} data-mouth={mouth} data-extra={extra} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <path className="bf-tile" d={TILE} />
      <g data-x="blush">
        <ellipse className="bf-cheek" cx={66} cy={150} rx={18} ry={11} />
        <ellipse className="bf-cheek" cx={190} cy={150} rx={18} ry={11} />
      </g>
      <g data-x="grump">
        <path className="bf-st bf-thin" d="M72 70L106 82" />
        <path className="bf-st bf-thin" d="M184 70L150 82" />
      </g>
      <path data-x="puzzled" className="bf-st bf-thin" d="M150 62L182 54" />
      <g className="bf-gaze">
        <g data-e="open wink">
          <g className="bf-lid" data-e="open">
            <rect className="bf-feat" x={76} y={66} width={30} height={56} rx={15} />
          </g>
          <g className="bf-lid">
            <rect className="bf-cur" x={150} y={66} width={30} height={56} rx={15} />
          </g>
        </g>
        <path data-e="happy wink" className="bf-st" d="M76 104Q91 74 106 104" />
        <path data-e="happy" className="bf-st bf-st-cur" d="M150 104Q165 74 180 104" />
        <path data-e="closed" className="bf-st" d="M76 96Q91 112 106 96" />
        <path data-e="closed" className="bf-st bf-st-cur" d="M150 96Q165 112 180 96" />
        <path data-e="dizzy" className="bf-st bf-mid" d={SPIRAL(91)} />
        <path data-e="dizzy" className="bf-st bf-mid bf-st-cur" d={SPIRAL(165)} />
        <path data-e="stars" className="bf-st bf-thin" d={STAR(91)} />
        <path data-e="stars" className="bf-st bf-thin bf-st-cur" d={STAR(165)} />
        <circle data-e="dots" className="bf-feat" cx={91} cy={96} r={13} />
        <circle data-e="dots" className="bf-feat" cx={165} cy={96} r={13} />
      </g>
      <path data-m="smile" className="bf-st" d="M170.4 150.5A50 50 0 0 1 85.6 150.5" />
      <path data-m="big" className="bf-st" d="M78.6 142A56 56 0 0 0 177.4 142" />
      <path data-m="flat" className="bf-st" d="M106 166H150" />
      <path data-m="wavy" className="bf-st" d="M100 168Q114 158 128 168T156 168" />
      <path data-m="o" className="bf-st" d="M128 168m-13 0a13 13 0 1 0 26 0a13 13 0 1 0 -26 0" />
      <path data-m="tiny" className="bf-st" d="M116 162Q128 170 140 162" />
      <ellipse data-m="yawn" className="bf-feat" cx={128} cy={166} rx={20} ry={24} />
      <g data-x="hands">
        <Hand tx={92} rot={14} />
        <Hand tx={164} rot={-14} />
      </g>
      <g data-x="zz">
        <path className="bf-zz" d="M214 40h22l-22 24h22" />
        <path className="bf-zz bf-zz-2" d="M238 12h14l-14 16h14" />
      </g>
    </svg>
  );
}
