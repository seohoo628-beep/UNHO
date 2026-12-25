"use client";

import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatWonInput, parseWonInput, wonCaretAfterFormat } from "@th/lib/wonInput";

export type WonInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "defaultValue" | "onChange" | "type" | "inputMode"
> & {
  /** 저장된 숫자 값. 0이면 빈 칸으로 보인다(showZero 면 "0"). */
  value: number | string | null | undefined;
  /** 숫자로 바꾼 값과 표시 문자열("1,500,000")을 함께 돌려준다. */
  onValueChange: (value: number, text: string) => void;
  /** 음수(-) 입력 허용. 기본은 숫자만 남긴다. */
  allowNegative?: boolean;
  /** 0을 빈 칸 대신 "0"으로 보여 준다. */
  showZero?: boolean;
};

function toNumber(value: WonInputProps["value"], allowNegative: boolean): number {
  if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : 0;
  return parseWonInput(value, { allowNegative });
}

/** 바깥 값(저장된 숫자 등)을 화면 표시 문자열로 바꾼다. */
function toText(value: WonInputProps["value"], showZero: boolean, allowNegative: boolean): string {
  if (value == null) return "";
  if (typeof value === "string" && value.trim() === "") return "";
  const n = toNumber(value, allowNegative);
  if (n === 0 && !showZero) return "";
  return formatWonInput(String(n), { allowNegative });
}

// 서버 렌더링에서는 useLayoutEffect 경고가 나지 않도록 useEffect로 대신한다.
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * 금액 입력 칸. 타이핑·붙여넣기 즉시 천 단위 콤마를 붙이고(inputMode numeric),
 * 바깥에는 순수한 숫자만 넘긴다. 커서는 같은 숫자 옆에 머문다.
 */
export const WonInput = forwardRef<HTMLInputElement, WonInputProps>(function WonInput(
  { value, onValueChange, allowNegative = false, showZero = false, ...rest },
  ref,
) {
  const opts = { allowNegative };
  const external = toText(value, showZero, allowNegative);
  const [text, setText] = useState(external);
  const me = useRef<HTMLInputElement | null>(null);
  const caret = useRef<number | null>(null);

  // 저장 값 불러오기·초기화처럼 바깥 값이 바뀌면 표시를 맞춘다.
  useEffect(() => {
    setText(external);
  }, [external]);

  // 값이 그려진 바로 뒤에 커서를 제자리로 돌려놓는다.
  useIsoLayoutEffect(() => {
    const el = me.current;
    if (caret.current == null || !el) return;
    const pos = caret.current;
    caret.current = null;
    if (document.activeElement === el) el.setSelectionRange(pos, pos);
  });

  const setRefs = (node: HTMLInputElement | null) => {
    me.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node;
  };

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    const raw = el.value;
    const cursor = el.selectionStart ?? raw.length;
    const next = formatWonInput(raw, opts);
    const n = parseWonInput(next, opts);
    const pos = wonCaretAfterFormat(raw, cursor, next, opts);
    caret.current = pos;
    setText(next);
    onValueChange(n, next);
  }

  return (
    <input
      {...rest}
      ref={setRefs}
      type="text"
      inputMode={allowNegative ? "decimal" : "numeric"}
      autoComplete="off"
      value={text}
      onChange={handleChange}
    />
  );
});
