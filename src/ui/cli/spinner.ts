import oraSpinner, { type Ora } from "ora";

export interface SpinnerStream extends NodeJS.WritableStream {
  isTTY?: boolean;
  columns?: number;
}

export function canAnimate(stream: SpinnerStream): boolean {
  return (
    stream.isTTY === true &&
    typeof stream.columns === "number" &&
    Number.isFinite(stream.columns) &&
    stream.columns > 0
  );
}

function defaultStream(): SpinnerStream {
  return process.stderr.isTTY ? process.stderr : process.stdout;
}

export function spinner(
  text: string,
  stream: SpinnerStream = defaultStream(),
): Ora {
  return oraSpinner({
    text,
    stream: stream as NodeJS.WritableStream,
    ...(canAnimate(stream) ? {} : { isEnabled: false }),
  });
}
