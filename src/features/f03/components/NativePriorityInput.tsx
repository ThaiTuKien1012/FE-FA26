import { useEffect, useRef, type InputHTMLAttributes } from 'react';
import type { F03Decimal } from '../f03.decimal';
import { nativePriorityStep, stepPriorityStrength } from '../f03.priority-step';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'type' | 'step' | 'min' | 'max' | 'onChange'> & {
  value: string; maximum?: F03Decimal; onValueChange: (value: string) => void;
};

/** An unstyled native number input. Only stepping is customized, never its UI. */
export function NativePriorityInput({ value, maximum, onValueChange, disabled, onKeyDown, onPointerDown, onBlur, ...props }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pointerActive = useRef(false), spinnerInput = useRef(false);
  const pointerDirection = useRef<1 | -1>(1);
  useEffect(() => {
    const node = input.current;
    const clear = () => { pointerActive.current = false; spinnerInput.current = false; };
    const beforeInput = (event: InputEvent) => {
      spinnerInput.current = pointerActive.current && event.isTrusted && event.inputType === 'insertText';
    };
    node?.addEventListener('beforeinput', beforeInput);
    window.addEventListener('pointerup', clear, true);
    window.addEventListener('pointercancel', clear, true);
    return () => { node?.removeEventListener('beforeinput', beforeInput); window.removeEventListener('pointerup', clear, true); window.removeEventListener('pointercancel', clear, true); };
  }, []);
  return <input {...props} ref={input} type="number" min="0" max={maximum} step={nativePriorityStep(value, maximum)} value={value} disabled={disabled}
    onPointerDown={event => {
      pointerActive.current = true;
      const bounds = event.currentTarget.getBoundingClientRect();
      pointerDirection.current = event.clientY < bounds.top + bounds.height / 2 ? 1 : -1;
      onPointerDown?.(event);
    }}
    onBlur={event => { pointerActive.current = false; spinnerInput.current = false; onBlur?.(event); }}
    onKeyDown={event => {
      onKeyDown?.(event);
      if (disabled || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault(); spinnerInput.current = false;
      const next = stepPriorityStrength(value, event.key === 'ArrowUp' ? 1 : -1, maximum);
      if (next !== null && next !== value) onValueChange(next);
    }}
    onChange={event => {
      if (disabled) return;
      const nativeSpinner = spinnerInput.current && event.nativeEvent.isTrusted && !('inputType' in event.nativeEvent);
      spinnerInput.current = false;
      let next = event.target.value;
      if (nativeSpinner) {
        // Native spinner input events are plain trusted Events; typed/pasted
        // values are InputEvents and must pass through without normalization.
        // The browser's proposed value can already be rounded for large
        // decimals, so infer intent from the native arrow, never that value.
        next = stepPriorityStrength(value, pointerDirection.current, maximum) ?? value;
      }
      onValueChange(next);
    }} />;
}
