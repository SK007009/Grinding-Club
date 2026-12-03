import { useMemo } from "react";
import { useTheme } from "../../context/ThemeContext";

interface Star {
  x: number;
  y: number;
  r: number;
  opacity: number;
  delay: number;
}

function seededStars(count: number): Star[] {
  let seed = 20260402;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  return Array.from({ length: count }, () => ({
    x: random() * 1440,
    y: random() * 380,
    r: 0.35 + random() * 1.05,
    opacity: 0.16 + random() * 0.5,
    delay: random() * 9,
  }));
}

interface ScenePalette {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  skyHorizon: string;
  horizonGlow: string;
  celestial: string;
  ridge: string;
  cloud: string;
  quartzLit: string;
  quartzMid: string;
  quartzShadow: string;
  quartzDeep: string;
  facetShadow: string;
  facetLight: string;
  rim: string;
  intradosTop: string;
  intradosBottom: string;
  innerGlow: string;
  stairFace: string;
  stairTread: string;
  stairLabel: string;
  water: string;
  waterReflection: string;
  causeway: string;
  causewayEdge: string;
  figure: string;
  shadow: string;
  mist: string;
  beam: string;
  beamOpacity: number;
}

/** Moonlit slate-quartz monolith under a veiled moon. */
const DARK: ScenePalette = {
  skyTop: "#080F18",
  skyMid: "#162436",
  skyLow: "#22344A",
  skyHorizon: "#D8B586",
  horizonGlow: "#D8B586",
  celestial: "#E8D9C2",
  ridge: "#0A1622",
  cloud: "#C3D3E2",
  quartzLit: "#516B87",
  quartzMid: "#3A5069",
  quartzShadow: "#2B3E54",
  quartzDeep: "#24364A",
  facetShadow: "#1B2B3D",
  facetLight: "#DCE6F2",
  rim: "#DCE6F2",
  intradosTop: "#E8C696",
  intradosBottom: "#A88355",
  innerGlow: "#F3DDBB",
  stairFace: "#E6C696",
  stairTread: "#A88355",
  stairLabel: "#3A2B18",
  water: "#1B2C3F",
  waterReflection: "#D8B586",
  causeway: "#243646",
  causewayEdge: "#DCE6F2",
  figure: "#05090F",
  shadow: "#000000",
  mist: "#E8C696",
  beam: "#D8B586",
  beamOpacity: 0.14,
};

/** Sunlit glacier quartz against a rich clear-day sky. */
const LIGHT: ScenePalette = {
  skyTop: "#4BA8E6",
  skyMid: "#8ACCF4",
  skyLow: "#D9F0FC",
  skyHorizon: "#EAF7FF",
  horizonGlow: "#FFFDF8",
  celestial: "#FFFDF8",
  ridge: "#C6E2F5",
  cloud: "#FFFFFF",
  quartzLit: "#CFE4F5",
  quartzMid: "#BFD9EE",
  quartzShadow: "#A9C8E2",
  quartzDeep: "#93B7D4",
  facetShadow: "#7FA4C4",
  facetLight: "#FFFFFF",
  rim: "#FFFFFF",
  intradosTop: "#FFFDF8",
  intradosBottom: "#F6E2BE",
  innerGlow: "#FFFFFF",
  stairFace: "#FFFDF8",
  stairTread: "#F6E2BE",
  stairLabel: "#0E2238",
  water: "#BFE2F7",
  waterReflection: "#FFFFFF",
  causeway: "#D6EDFB",
  causewayEdge: "#FFFFFF",
  figure: "#0E2238",
  shadow: "#5E8FB4",
  mist: "#FFFFFF",
  beam: "#FFF6DF",
  beamOpacity: 0.42,
};

/** Front face: outer trapezoid + asymmetrical arch cutout (evenodd). */
const FRONT_FACE =
  "M612 126 L1172 72 L1172 860 L612 806 Z " +
  "M740 806 L740 536 C740 372 806 300 885 300 " +
  "C954 300 1020 366 1020 508 L1020 860 Z";

const ARCH_CUTOUT =
  "M740 806 L740 536 C740 372 806 300 885 300 " +
  "C954 300 1020 366 1020 508 L1020 860";

/** Warm lit ribbon along the inner-left jamb and arch soffit. */
const INTRADOS_RIBBON =
  "M740 806 L740 536 C740 372 806 300 885 300 " +
  "C954 300 1020 366 1020 508 L990 398 " +
  "C972 344 930 336 885 336 C824 336 776 400 776 560 L776 806 Z";

const INTRADOS_BRIGHT_EDGE =
  "M740 806 L740 536 C740 372 806 300 885 300 C954 300 1020 366 1020 508";

const CAUSEWAY = "M60 900 L330 900 L960 844 L812 828 Z";

const FACETS = [
  "M616 806 L736 700 L736 806 Z",
  "M616 620 L736 560 L736 660 Z",
  "M616 320 L736 286 L736 380 Z",
  "M1024 780 L1168 750 L1168 860 Z",
  "M1024 548 L1168 520 L1168 648 Z",
  "M1024 268 L1168 236 L1168 356 Z",
  "M760 204 L862 184 L862 276 Z",
  "M946 184 L1040 170 L1040 274 Z",
];

const FACET_SHADOWS = [
  "M616 700 L616 806 L688 800 Z",
  "M616 400 L616 540 L702 520 Z",
  "M1024 640 L1024 760 L1112 786 Z",
  "M900 300 L946 300 L946 360 Z",
];

const VEINS = [
  "M624 796 L732 560",
  "M646 806 L738 664",
  "M662 786 L738 702",
  "M1032 792 L1164 640",
  "M1052 802 L1168 700",
  "M828 174 L900 246",
  "M964 164 L1016 246",
];

const STAIR_TREADS = Array.from({ length: 7 }, (_, index) => {
  const t = index / 6;
  return {
    leftX: 740 + 60 * t,
    rightX: 1020 - 54 * t,
    leftY: 806 - 142 * t,
    rightY: 860 - 158 * t,
  };
});

/**
 * Three-quarter architectural perspective (~25° yaw around the vertical axis).
 * Every pillar edge stays plumb: only the lintel and base slopes converge.
 * The opening sits right-of-centre (~62%), leaving the left copy column clear.
 * All motion is transform/opacity only and disabled under reduced motion.
 */
export function ArchwayHeroScene() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const palette = isLight ? LIGHT : DARK;
  const stars = useMemo(() => seededStars(52), []);

  return (
    <div
      aria-hidden
      className="absolute inset-0 overflow-hidden"
      style={{ backgroundColor: palette.skyTop }}
    >
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="quartzSky" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor={palette.skyTop} />
            <stop offset="52%" stopColor={palette.skyMid} />
            <stop offset="82%" stopColor={palette.skyLow} />
            <stop offset="100%" stopColor={palette.skyHorizon} />
          </linearGradient>

          <radialGradient id="quartzHorizonGlow" cx="0.84" cy="0.82" r="0.55">
            <stop
              offset="0%"
              stopColor={palette.horizonGlow}
              stopOpacity={isLight ? 0.42 : 0.34}
            />
            <stop
              offset="45%"
              stopColor={palette.horizonGlow}
              stopOpacity={isLight ? 0.16 : 0.14}
            />
            <stop offset="100%" stopColor={palette.horizonGlow} stopOpacity="0" />
          </radialGradient>

          <radialGradient id="quartzCelestialHalo" cx="0.5" cy="0.5" r="0.5">
            <stop
              offset="0%"
              stopColor={palette.celestial}
              stopOpacity={isLight ? 0.8 : 0.24}
            />
            <stop offset="100%" stopColor={palette.celestial} stopOpacity="0" />
          </radialGradient>

          <linearGradient id="quartzFace" x1="0" y1="0" x2="0.9" y2="1">
            <stop offset="0%" stopColor={palette.quartzLit} />
            <stop offset="48%" stopColor={palette.quartzMid} />
            <stop offset="100%" stopColor={palette.quartzShadow} />
          </linearGradient>

          <linearGradient id="quartzBevel" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={palette.quartzDeep} />
            <stop offset="45%" stopColor={palette.quartzLit} />
            <stop offset="100%" stopColor={palette.rim} />
          </linearGradient>

          <linearGradient id="quartzCap" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.facetLight} stopOpacity="0.9" />
            <stop offset="100%" stopColor={palette.quartzMid} stopOpacity="0.2" />
          </linearGradient>

          <linearGradient id="quartzIntrados" x1="0" y1="0" x2="0.7" y2="0.4">
            <stop offset="0%" stopColor={palette.intradosTop} />
            <stop offset="100%" stopColor={palette.intradosBottom} />
          </linearGradient>

          <radialGradient id="quartzInnerGlow" cx="0.5" cy="0.82" r="0.66">
            <stop
              offset="0%"
              stopColor={palette.innerGlow}
              stopOpacity={isLight ? 0.9 : 0.6}
            />
            <stop
              offset="100%"
              stopColor={palette.innerGlow}
              stopOpacity="0"
            />
          </radialGradient>

          <linearGradient id="quartzStair" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.stairFace} />
            <stop offset="100%" stopColor={palette.innerGlow} />
          </linearGradient>

          <linearGradient id="quartzWater" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.water} stopOpacity="0.9" />
            <stop offset="100%" stopColor={palette.water} stopOpacity="0.35" />
          </linearGradient>

          <linearGradient id="quartzReflection" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={palette.waterReflection}
              stopOpacity={isLight ? 0.34 : 0.18}
            />
            <stop offset="100%" stopColor={palette.waterReflection} stopOpacity="0" />
          </linearGradient>

          <linearGradient id="quartzCloud" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={palette.cloud}
              stopOpacity={isLight ? 0.85 : 0.24}
            />
            <stop offset="100%" stopColor={palette.cloud} stopOpacity="0" />
          </linearGradient>

          <linearGradient id="quartzBeam" x1="1" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={palette.beam}
              stopOpacity={palette.beamOpacity}
            />
            <stop offset="100%" stopColor={palette.beam} stopOpacity="0" />
          </linearGradient>

          <linearGradient id="quartzRidge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.ridge} stopOpacity="0.95" />
            <stop offset="100%" stopColor={palette.ridge} stopOpacity="0.4" />
          </linearGradient>

          <filter id="quartzCloudBlur" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="quartzWispBlur" x="-40%" y="-60%" width="180%" height="220%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
        </defs>

        {/* Sky, low-right warm glow */}
        <rect width="1440" height="900" fill="url(#quartzSky)" />
        <ellipse cx="1210" cy="790" rx="640" ry="300" fill="url(#quartzHorizonGlow)" />

        {/* Veiled moon top-left (dark) / low sun (light) */}
        {isLight ? (
          <>
            <circle cx="1196" cy="150" r="180" fill="url(#quartzCelestialHalo)" />
            <circle cx="1196" cy="150" r="26" fill={palette.celestial} opacity="0.9" />
          </>
        ) : (
          <>
            <g fill="#F4F2EE">
              {stars.map((star, index) => (
                <circle
                  key={index}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  className="scene-star"
                  style={
                    {
                      "--star-opacity": star.opacity,
                      animationDelay: `${star.delay}s`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </g>
            <circle cx="300" cy="152" r="132" fill="url(#quartzCelestialHalo)" />
            <circle cx="300" cy="152" r="24" fill={palette.celestial} opacity="0.22" />
          </>
        )}

        {/* Parallax clouds: two layers behind the gateway */}
        <g
          filter="url(#quartzCloudBlur)"
          className="scene-cloud scene-cloud-back"
        >
          <ellipse cx="180" cy="250" rx="150" ry="34" fill="url(#quartzCloud)" />
          <ellipse cx="272" cy="232" rx="100" ry="26" fill="url(#quartzCloud)" />
          <ellipse cx="118" cy="260" rx="80" ry="22" fill="url(#quartzCloud)" />
        </g>
        <g
          filter="url(#quartzCloudBlur)"
          className="scene-cloud scene-cloud-mid"
        >
          <ellipse cx="1116" cy="206" rx="160" ry="30" fill="url(#quartzCloud)" />
          <ellipse cx="1214" cy="184" rx="96" ry="24" fill="url(#quartzCloud)" />
          <ellipse cx="1042" cy="212" rx="88" ry="20" fill="url(#quartzCloud)" />
        </g>

        {/* Distant ridges */}
        <path
          d="M0 760 L180 716 L320 750 L470 706 L640 752 L810 714 L980 756 L1140 718 L1290 754 L1440 716 L1440 900 L0 900 Z"
          fill="url(#quartzRidge)"
          opacity={isLight ? 0.85 : 0.9}
        />

        {/* Reflective water plane below the gateway */}
        <rect y="816" width="1440" height="84" fill="url(#quartzWater)" />
        <path
          d="M0 816 H1440"
          stroke={isLight ? "#FFFFFF" : "#D8B586"}
          strokeOpacity={isLight ? 0.5 : 0.16}
          strokeWidth="1"
        />
        {[856, 870, 884, 896].map((y, index) => (
          <path
            key={y}
            d={`M${140 + index * 60} ${y} H${1120 - index * 70}`}
            stroke={isLight ? "#FFFFFF" : "#D8B586"}
            strokeOpacity={isLight ? 0.32 : 0.12}
            strokeWidth="1"
          />
        ))}
        <rect
          x="740"
          y="860"
          width="280"
          height="40"
          fill="url(#quartzReflection)"
        />

        {/* Warm light spilling out of the gateway */}
        <ellipse cx="885" cy="700" rx="190" ry="220" fill="url(#quartzInnerGlow)" />

        {/* Ascending perspective stairs inside the opening */}
        <g>
          <path
            d="M740 806 L1020 860 L966 634 L806 664 Z"
            fill="url(#quartzStair)"
            opacity={isLight ? 0.95 : 0.9}
          />
          {STAIR_TREADS.map((tread) => (
            <path
              key={`${tread.leftY}-${tread.rightY}`}
              d={`M${tread.leftX} ${tread.leftY} L${tread.rightX} ${tread.rightY}`}
              stroke={palette.stairTread}
              strokeOpacity="0.8"
              strokeWidth="1.6"
            />
          ))}
          <text
            x="888"
            y="758"
            textAnchor="middle"
            fontSize="11"
            letterSpacing="3.4"
            fill={palette.stairLabel}
            opacity="0.9"
            fontFamily="Outfit, sans-serif"
          >
            99 %ile
          </text>
          <text
            x="888"
            y="722"
            textAnchor="middle"
            fontSize="11"
            letterSpacing="4"
            fill={palette.stairLabel}
            opacity="0.85"
            fontFamily="Outfit, sans-serif"
          >
            DREAM NIT
          </text>
        </g>

        {/* Thick inner-left depth wall + lit arch underside (intrados) */}
        <path d={INTRADOS_RIBBON} fill="url(#quartzIntrados)" />
        <path
          d={INTRADOS_BRIGHT_EDGE}
          fill="none"
          stroke={palette.intradosTop}
          strokeOpacity={isLight ? 0.9 : 0.75}
          strokeWidth="2.2"
        />
        <path
          d="M776 806 L776 560 C776 400 824 336 885 336"
          fill="none"
          stroke={palette.mist}
          strokeOpacity={isLight ? 0.35 : 0.28}
          strokeWidth="16"
        />

        {/* Soft golden mist over the stairs */}
        <ellipse
          cx="885"
          cy="640"
          rx="150"
          ry="130"
          fill={palette.mist}
          opacity={isLight ? 0.3 : 0.18}
        />

        {/* Veins continuing across the inner depth wall */}
        <g
          fill="none"
          stroke={palette.facetLight}
          strokeOpacity={isLight ? 0.2 : 0.18}
          strokeWidth="1"
        >
          <path d="M780 780 C780 560 794 430 885 372" />
          <path d="M800 790 C796 600 810 470 885 404" />
        </g>

        {/* Atmospheric separation so the quartz never melts into the sky */}
        <ellipse
          cx="892"
          cy="470"
          rx="330"
          ry="430"
          fill={isLight ? "#3D6C93" : "#000000"}
          opacity={isLight ? 0.12 : 0.2}
          filter="url(#quartzCloudBlur)"
        />

        {/* Quartz monolith front face with the cutout */}
        <path fillRule="evenodd" d={FRONT_FACE} fill="url(#quartzFace)" />

        {/* Sloping top lintel cap */}
        <path d="M612 126 L1172 72 L1166 96 L606 148 Z" fill="url(#quartzCap)" />
        <path
          d="M606 148 L1166 96"
          stroke={palette.quartzShadow}
          strokeOpacity="0.55"
          strokeWidth="1.2"
        />

        {/* Crystal facet planes */}
        <g fill={palette.facetLight} opacity={isLight ? 0.42 : 0.22}>
          {FACETS.map((facet) => (
            <path key={facet} d={facet} />
          ))}
        </g>
        <g fill={palette.facetShadow} opacity={isLight ? 0.38 : 0.3}>
          {FACET_SHADOWS.map((facet) => (
            <path key={facet} d={facet} />
          ))}
        </g>

        {/* Subtle mineral veins */}
        <g
          fill="none"
          stroke={palette.facetLight}
          strokeOpacity={isLight ? 0.14 : 0.15}
          strokeWidth="1"
        >
          {VEINS.map((vein) => (
            <path key={vein} d={vein} />
          ))}
        </g>

        {/* Thin outer-right bevel face, catching specular light */}
        <path
          d="M1152 84 L1172 72 L1172 860 L1150 852 Z"
          fill="url(#quartzBevel)"
        />
        <path
          d="M1152 84 L1172 72 M1152 84 L1150 852 M1150 852 L1172 860"
          fill="none"
          stroke={palette.rim}
          strokeOpacity="0.8"
          strokeWidth="1.2"
        />

        {/* Specular architectural edges: silhouette + arch curve */}
        <path
          d="M612 126 L1172 72 L1172 860 L612 806 Z"
          fill="none"
          stroke={palette.rim}
          strokeOpacity={isLight ? 0.95 : 0.85}
          strokeWidth="1.8"
        />
        <path
          d="M612 126 L1172 72"
          fill="none"
          stroke={palette.rim}
          strokeOpacity="0.95"
          strokeWidth="2.4"
        />
        <path
          d={ARCH_CUTOUT}
          fill="none"
          stroke={palette.rim}
          strokeOpacity={isLight ? 0.95 : 0.85}
          strokeWidth="1.6"
        />

        {/* Sleek perspective causeway into the angled opening */}
        <path d={CAUSEWAY} fill={palette.causeway} />
        <path
          d="M812 828 L960 844"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.9 : 0.55}
          strokeWidth="1.4"
        />
        <path
          d="M180 894 L930 842"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.6 : 0.28}
          strokeWidth="1"
        />
        <path
          d="M60 900 L330 900"
          stroke={palette.causewayEdge}
          strokeOpacity={isLight ? 0.8 : 0.4}
          strokeWidth="1.4"
        />

        {/* Solitary silhouetted aspirant in front of the gateway */}
        <g>
          <path
            d="M806 858 L950 868 L934 880 L784 868 Z"
            fill={palette.shadow}
            opacity={isLight ? 0.24 : 0.42}
          />
          <g fill={palette.figure}>
            <circle cx="900" cy="800" r="4.6" />
            <path d="M893 858 L894 832 Q895 814 900 812 Q905 814 906 832 L907 858 Z" />
          </g>
        </g>

        {/* Foreground parallax wisp drifting across the pillar mid-section */}
        <g
          filter="url(#quartzWispBlur)"
          className="scene-cloud scene-cloud-front"
          opacity={isLight ? 0.55 : 0.35}
        >
          <ellipse cx="700" cy="470" rx="170" ry="26" fill="url(#quartzCloud)" />
          <ellipse cx="860" cy="458" rx="140" ry="22" fill="url(#quartzCloud)" />
          <ellipse cx="1010" cy="476" rx="150" ry="24" fill="url(#quartzCloud)" />
        </g>

        {/* Daylight beam across the foreground */}
        <path d="M1020 850 L740 840 L220 900 L900 900 Z" fill="url(#quartzBeam)" />
      </svg>

      {isLight ? (
        <div className="scene-haze" />
      ) : (
        <>
          <div className="scene-mist scene-mist-a" />
          <div className="scene-mist scene-mist-b" />
          <div className="scene-vignette" />
        </>
      )}
    </div>
  );
}
