import { useState, type ImgHTMLAttributes } from "react";

type Props = ImgHTMLAttributes<HTMLImageElement> & { src: string };

export function QuestionImage(props: Props) {
  return <ImageWithRetry key={props.src} {...props} />;
}

function ImageWithRetry({ src, ...props }: Props) {
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  if (failed) return <span role="status" className="text-sm">
    Question image could not be loaded.{" "}
    <button type="button" className="underline" onClick={() => {
      setRetry(value => value + 1);
      setFailed(false);
    }}>Retry image</button>
  </span>;
  const url = retry && src.startsWith("/") ? new URL(src, window.location.origin) : null;
  if (url) url.searchParams.set("retry", String(retry));
  return <img {...props} src={url?.href ?? src} onError={() => setFailed(true)} />;
}
