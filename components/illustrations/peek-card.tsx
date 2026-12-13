import { Face } from "../face";

/**
 * The not-found picture: the face rising from behind a card, eyes up,
 * as if looking for the page with you. Calm, not a joke.
 */
export function PeekCard({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`relative h-[210px] w-[320px] max-w-full ${className}`}>
      <div className="face-rise absolute top-0 left-1/2 -ml-20">
        <Face state="peek" size={160} />
      </div>
      <div className="absolute inset-x-0 bottom-0 flex h-[104px] flex-col justify-center gap-2.5 rounded-[30px] border border-line bg-surface px-7 shadow-pop">
        <span className="block h-[9px] w-[62%] rounded-full bg-tint" />
        <span className="block h-[9px] w-[84%] rounded-full bg-tint" />
        <span className="block h-[9px] w-[46%] rounded-full bg-tint" />
      </div>
    </div>
  );
}
