import { memo, useMemo, type Ref } from 'react';
import {
  CEKILIS_LABELED_SLICE_LIMIT,
  computeWheelSlices,
  getSliceLabelLayout,
  getWheelSliceColor,
  truncateLabel,
  type CekilisCandidate,
} from './cekilisCore';

const CENTER = 500;
const OUTER_RADIUS = 478;
const INNER_RADIUS = 92;

const point = (radius: number, angle: number) => {
  const radian = ((angle - 90) * Math.PI) / 180;
  return { x: CENTER + (radius * Math.cos(radian)), y: CENTER + (radius * Math.sin(radian)) };
};

const slicePath = (start: number, end: number) => {
  // A full circle (single slice) cannot be drawn with one arc.
  if (end - start >= 359.999) {
    return [
      `M ${CENTER} ${CENTER - OUTER_RADIUS}`,
      `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 1 1 ${CENTER - 0.01} ${CENTER - OUTER_RADIUS}`,
      'Z',
    ].join(' ');
  }
  const outerStart = point(OUTER_RADIUS, start);
  const outerEnd = point(OUTER_RADIUS, end);
  const largeArc = end - start > 180 ? 1 : 0;
  return [
    `M ${CENTER} ${CENTER}`,
    `L ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    'Z',
  ].join(' ');
};

type WheelFaceProps = {
  candidates: CekilisCandidate[];
  /** Key of the revealed winner; its slice is highlighted, others dimmed. */
  highlightKey: string | null;
};

/** The rotating SVG face. Memoised: it only re-renders when the slices or highlight change. */
const WheelFace = memo(function WheelFace({ candidates, highlightKey }: WheelFaceProps) {
  const slices = useMemo(() => computeWheelSlices(candidates.map((item) => item.weight)), [candidates]);
  const count = candidates.length;
  const showLabels = count <= CEKILIS_LABELED_SLICE_LIMIT;
  const showPegs = count <= 72;

  return (
    <svg className="ck-wheel-svg" viewBox="0 0 1000 1000" aria-hidden="true" focusable="false">
      <circle cx={CENTER} cy={CENTER} r={OUTER_RADIUS + 14} className="ck-wheel-rim" />
      {candidates.map((candidate, index) => {
        const slice = slices[index];
        const color = getWheelSliceColor(index, count);
        const dimmed = highlightKey !== null && candidate.key !== highlightKey;
        const layout = showLabels
          ? getSliceLabelLayout(slice.end - slice.start, INNER_RADIUS, OUTER_RADIUS, count, candidate.name.length)
          : null;
        // Radial labels; slices on the left half are flipped so no label is upside down at rest.
        const flipped = slice.mid > 180;
        const labelX = flipped ? CENTER - (OUTER_RADIUS - 30) : CENTER + (OUTER_RADIUS - 30);
        return (
          <g key={candidate.key} className={dimmed ? 'ck-wheel-slice is-dimmed' : 'ck-wheel-slice'}>
            <path d={slicePath(slice.start, slice.end)} fill={color.fill} />
            {layout ? (
              <text
                x={labelX}
                y={CENTER}
                fontSize={layout.fontSize}
                textAnchor={flipped ? 'start' : 'end'}
                dominantBaseline="central"
                className={color.dark ? 'ck-wheel-label on-light' : 'ck-wheel-label'}
                transform={`rotate(${flipped ? slice.mid + 90 : slice.mid - 90} ${CENTER} ${CENTER})`}
              >
                {truncateLabel(candidate.name, layout.maxChars)}
              </text>
            ) : null}
          </g>
        );
      })}
      {showPegs && count > 1
        ? slices.map((slice, index) => {
          const peg = point(OUTER_RADIUS + 6, slice.start);
          return <circle key={`peg-${index}`} cx={peg.x} cy={peg.y} r={count > 36 ? 4 : 6} className="ck-wheel-peg" />;
        })
        : null}
      <circle cx={CENTER} cy={CENTER} r={INNER_RADIUS + 10} className="ck-wheel-hub-ring" />
    </svg>
  );
});

type CekilisWheelProps = {
  candidates: CekilisCandidate[];
  rotation: number;
  faceRef: Ref<HTMLDivElement>;
  highlightKey: string | null;
  spinning: boolean;
  canSpin: boolean;
  onSpin: () => void;
};

export function CekilisWheel({ candidates, rotation, faceRef, highlightKey, spinning, canSpin, onSpin }: CekilisWheelProps) {
  return (
    <div className={spinning ? 'ck-wheel is-spinning' : 'ck-wheel'}>
      <div className="ck-wheel-pointer" aria-hidden="true" />
      <div className="ck-wheel-face" ref={faceRef} style={{ transform: `rotate(${rotation}deg)` }}>
        <WheelFace candidates={candidates} highlightKey={highlightKey} />
      </div>
      <button
        type="button"
        className="ck-wheel-hub"
        onClick={onSpin}
        disabled={!canSpin || spinning}
        aria-label="Çarkı çevir"
        title="Çarkı çevir"
      >
        {spinning ? '…' : 'ÇEVİR'}
      </button>
    </div>
  );
}
