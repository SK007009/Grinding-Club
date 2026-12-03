declare module "react-katex" {
  import type { JSX, ReactNode } from "react";
  import type { KatexOptions } from "katex";

  export interface MathComponentProps {
    math: string;
    errorColor?: string;
    renderError?: (error: Error | TypeError) => ReactNode;
    settings?: KatexOptions;
  }

  export function InlineMath(props: MathComponentProps): JSX.Element;
  export function BlockMath(props: MathComponentProps): JSX.Element;
}
