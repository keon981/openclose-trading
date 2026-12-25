import { Button } from '#components/ui/button';
import { Field, FieldGroup, FieldLabel } from '#components/ui/field';
import { Input } from '#components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '#components/ui/popover';
import { ToggleGroup, ToggleGroupItem } from '#components/ui/toggle-group';
import { describeRange, getMetric, type ScreenRange } from '../market/screening.ts';

interface RangePillProps {
  isOpen: boolean;
  onChange: (range: ScreenRange) => void;
  onOpenChange: (isOpen: boolean) => void;
  onRemove: () => void;
  range: ScreenRange;
}

const readNumber = (text: string): number | null => (text === '' ? null : Number(text));

/** A condition on the toolbar, which opens to be changed. */
export function RangePill({ isOpen, onChange, onOpenChange, onRemove, range }: RangePillProps) {
  const { choices, label, unit } = getMetric(range.metric);
  const isSet = range.min !== null || range.max !== null;
  const fields = [
    { id: 'min', label: '最小', value: range.min },
    { id: 'max', label: '最大', value: range.max },
  ];

  return (
    <Popover onOpenChange={onOpenChange} open={isOpen}>
      <PopoverTrigger render={<Button size="sm" variant={isSet ? 'secondary' : 'outline'} />}>
        {describeRange(range)}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60">
        <PopoverHeader>
          <PopoverTitle>{unit ? `${label}（${unit}）` : label}</PopoverTitle>
        </PopoverHeader>
        {choices ? (
          <ToggleGroup
            aria-label={label}
            onValueChange={([picked]) => {
              const value = picked === undefined ? null : Number(picked);
              onChange({ ...range, max: value, min: value });
            }}
            size="sm"
            value={range.min === null ? [] : [String(range.min)]}
            variant="outline"
          >
            {choices.map((choice) => (
              <ToggleGroupItem key={choice.value} value={String(choice.value)}>
                {choice.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <FieldGroup className="grid grid-cols-2 gap-2">
            {fields.map((field) => (
              <Field key={field.id}>
                <FieldLabel htmlFor={`range-${field.id}`}>{field.label}</FieldLabel>
                <Input
                  defaultValue={field.value ?? ''}
                  id={`range-${field.id}`}
                  onChange={({ target }) =>
                    onChange({ ...range, [field.id]: readNumber(target.value) })
                  }
                  step="any"
                  type="number"
                />
              </Field>
            ))}
          </FieldGroup>
        )}
        <Button className="self-start" onClick={onRemove} size="xs" variant="ghost">
          移除條件
        </Button>
      </PopoverContent>
    </Popover>
  );
}
