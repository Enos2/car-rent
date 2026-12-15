// Project: Via Nostra
// File: mobile/src/MonthCalendar.tsx
// Purpose: A calendar for a car's page in the app: one month at a time (with arrows to go
//          earlier or later), the days that are booked or blocked greyed out, and a tap on
//          the pick-up day and then the return day to choose the dates. The days between
//          are highlighted. It follows the booking rules and says why when a tapped day
//          cannot be used.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  addMonths,
  isNightTaken,
  isPickable,
  monthGrid,
  monthStart,
  monthTitle,
  pickDay,
} from './calendarLogic';
import type { CalendarRules, DateRange } from './calendarLogic';
import { colors } from './theme';

type Props = {
  ranges: DateRange[];
  today: string;
  start: string;
  end: string;
  minDays: number;
  maxDays: number;
  onChange: (start: string, end: string) => void;
};

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS_AHEAD = 11;

export default function MonthCalendar(props: Props) {
  const [offset, setOffset] = useState(0);
  const [hint, setHint] = useState('');

  const rules: CalendarRules = {
    today: props.today,
    minDays: props.minDays,
    maxDays: props.maxDays,
    ranges: props.ranges,
  };
  const current = { start: props.start, end: props.end };
  const firstOfMonth = addMonths(monthStart(props.today), offset);
  const cells = monthGrid(firstOfMonth);
  const weeks: Array<Array<string | null>> = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }

  function tap(day: string) {
    const result = pickDay(current, day, rules);
    setHint(result.hint);
    if (result.start !== props.start || result.end !== props.end) {
      props.onChange(result.start, result.end);
    }
  }

  return (
    <View style={{ marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <Pressable disabled={offset <= 0} onPress={() => setOffset(offset - 1)} style={{ padding: 8, opacity: offset <= 0 ? 0.3 : 1 }}>
          <Text style={{ fontSize: 20, color: colors.primary, fontWeight: '800' }}>‹</Text>
        </Pressable>
        <Text style={{ fontWeight: '800', color: colors.text }}>{monthTitle(firstOfMonth)}</Text>
        <Pressable
          disabled={offset >= MONTHS_AHEAD}
          onPress={() => setOffset(offset + 1)}
          style={{ padding: 8, opacity: offset >= MONTHS_AHEAD ? 0.3 : 1 }}
        >
          <Text style={{ fontSize: 20, color: colors.primary, fontWeight: '800' }}>›</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((name) => (
          <View key={name} style={{ flex: 1, alignItems: 'center', paddingBottom: 4 }}>
            <Text style={{ color: colors.muted, fontSize: 11 }}>{name}</Text>
          </View>
        ))}
      </View>

      {weeks.map((week, weekIndex) => (
        <View key={`${firstOfMonth}-${weekIndex}`} style={{ flexDirection: 'row' }}>
          {week.map((day, index) => {
            if (!day) {
              return <View key={`blank-${index}`} style={{ flex: 1, height: 40 }} />;
            }
            const taken = isNightTaken(day, props.ranges);
            const past = day < props.today;
            const pickable = isPickable(day, current, rules);
            const isEdge = day === props.start || day === props.end;
            const inside = Boolean(props.start && props.end && day > props.start && day < props.end);
            return (
              <Pressable
                key={day}
                disabled={!pickable}
                onPress={() => tap(day)}
                accessibilityLabel={`${day}${taken ? ', booked' : ''}`}
                style={{
                  flex: 1,
                  height: 40,
                  margin: 1,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isEdge ? colors.primary : inside ? '#dbe8ff' : taken ? '#eceff3' : 'transparent',
                  borderWidth: pickable && !isEdge ? 1 : 0,
                  borderColor: colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    color: isEdge ? '#ffffff' : taken ? '#8d98a8' : past ? '#c3cad4' : colors.text,
                    textDecorationLine: taken && !pickable ? 'line-through' : 'none',
                  }}
                >
                  {Number(day.slice(8))}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}

      <Text style={{ color: colors.muted, fontSize: 12, marginTop: 6 }}>
        Grey days are booked. Tap your pick-up day, then your return day. A car can come back the morning another rental starts.
      </Text>
      {hint ? <Text style={{ color: colors.danger, marginTop: 4 }}>{hint}</Text> : null}
    </View>
  );
}

// File: mobile/src/MonthCalendar.tsx
// END OF FILE