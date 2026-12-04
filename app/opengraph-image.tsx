import { ImageResponse } from "next/og";

export const dynamic = "force-static";
export const alt = "Ammur Hat Theke Palao - dodge the flying sandals!";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function Sandal({ color, rotate, left, top }: { color: string; rotate: number; left: number; top: number }) {
  return (
    <div
      style={{
        position: "absolute",
        left,
        top,
        width: 90,
        height: 180,
        borderRadius: "45px 45px 40px 40px",
        background: color,
        border: "6px solid rgba(0,0,0,0.35)",
        transform: `rotate(${rotate}deg)`,
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          marginTop: 40,
          width: 70,
          height: 70,
          borderTop: "14px solid #fff",
          borderLeft: "14px solid #fff",
          transform: "rotate(45deg)",
        }}
      />
    </div>
  );
}

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(160deg, #ffb74d 0%, #f06292 60%, #7b1fa2 100%)",
          position: "relative",
          fontFamily: "sans-serif",
        }}
      >
        <Sandal color="#1e6fd9" rotate={-25} left={20} top={40} />
        <Sandal color="#e53935" rotate={30} left={1080} top={210} />
        <Sandal color="#2e9e44" rotate={20} left={70} top={420} />
        <div style={{ fontSize: 88, fontWeight: 800, color: "#fff", textShadow: "0 6px 0 rgba(0,0,0,0.25)" }}>
          AMMUR HAT THEKE
        </div>
        <div style={{ fontSize: 120, fontWeight: 900, color: "#fff59d", textShadow: "0 6px 0 rgba(0,0,0,0.3)" }}>
          PALAO!
        </div>
        <div
          style={{
            marginTop: 30,
            fontSize: 40,
            color: "#3e2723",
            background: "#fff",
            padding: "14px 36px",
            borderRadius: 40,
          }}
        >
          Dodge the flying sandals. Can you beat my score?
        </div>
      </div>
    ),
    size,
  );
}
