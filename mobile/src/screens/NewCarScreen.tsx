// Project: Via Nostra
// File: mobile/src/screens/NewCarScreen.tsx
// Purpose: The form to add a car: its make, model, year, plate and facts, and its daily
//          price and deposit (typed in normal money, for example 5000). The currency starts
//          as Kenyan shillings, which M-Pesa needs in whole shillings. A button shows what
//          similar cars on Via Nostra charge per day (the cheapest, the typical and the
//          dearest), and can fill in the typical price. The car starts as a draft, and the
//          next screen is where photos and documents are added. The API checks everything
//          again.

import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { describeError, request } from '../api';
import { Chip } from '../chips';
import { formatMoney } from '../format';
import { useNav } from '../nav';
import { colors } from '../theme';
import { Button, Card, Heading, Input, Message, Muted } from '../ui';

const GEARBOXES = ['automatic', 'manual'];
const FUELS = ['petrol', 'diesel', 'hybrid', 'electric'];

type Guide = {
  currency: string;
  scope: string;
  count: number;
  minMinor: number | null;
  medianMinor: number | null;
  maxMinor: number | null;
  suggestedMinor: number | null;
};

const SCOPE_TEXT: Record<string, string> = {
  same_model: 'cars of the same make and model',
  same_make: 'cars of the same make (not enough of your model)',
  all: 'cars on Via Nostra (not enough close matches)',
  few: 'the few comparable cars there are',
};

// "50" or "50.25" in normal money becomes whole minor units (5000 or 5025). Anything
// else gives null.
function toMinor(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) {
    return null;
  }
  return Math.round(Number(clean) * 100);
}

export default function NewCarScreen() {
  const nav = useNav();
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [plate, setPlate] = useState('');
  const [color, setColor] = useState('');
  const [seats, setSeats] = useState('5');
  const [transmission, setTransmission] = useState('automatic');
  const [fuel, setFuel] = useState('petrol');
  const [currency, setCurrency] = useState('KES');
  const [price, setPrice] = useState('');
  const [deposit, setDeposit] = useState('');
  const [description, setDescription] = useState('');
  const [guide, setGuide] = useState<Guide | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function checkPrices() {
    setChecking(true);
    setGuide(null);
    setMessage('');
    const result = await request<Guide>(
      `/owner/price-guide?make=${encodeURIComponent(make.trim())}&currency=${currency.trim().toUpperCase()}${model.trim() ? `&model=${encodeURIComponent(model.trim())}` : ''}`,
    );
    setChecking(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    setGuide(result.data);
  }

  async function create() {
    const dailyPriceMinor = toMinor(price);
    const depositMinor = deposit.trim() === '' ? undefined : toMinor(deposit);
    if (dailyPriceMinor === null || depositMinor === null) {
      setMessage('Write the prices as numbers, like 5000.');
      return;
    }
    if (currency.trim().toUpperCase() === 'KES' && (dailyPriceMinor % 100 !== 0 || (depositMinor ?? 0) % 100 !== 0)) {
      setMessage('In Kenyan shillings, prices must be whole shillings (for example 5000), because M-Pesa cannot take cents.');
      return;
    }
    if (!/^\d{4}$/.test(year.trim()) || !/^\d{1,2}$/.test(seats.trim())) {
      setMessage('Write the year with 4 digits and the seats as a number.');
      return;
    }

    setBusy(true);
    setMessage('');
    const result = await request<{ car: { id: string } }>('/cars', {
      method: 'POST',
      body: {
        make: make.trim(),
        model: model.trim(),
        year: Number(year),
        plateNumber: plate.trim(),
        seats: Number(seats),
        transmission,
        fuelType: fuel,
        currency: currency.trim().toUpperCase(),
        dailyPriceMinor,
        ...(depositMinor !== undefined ? { depositMinor } : {}),
        ...(color.trim() ? { color: color.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      },
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(describeError(result.error));
      return;
    }
    nav.replace({ name: 'manageCar', id: result.data.car.id });
  }

  const canCheck = make.trim().length > 0 && /^[A-Za-z]{3}$/.test(currency.trim());

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      <Heading>Add a car</Heading>
      <Muted>Start with the basics. Next you add photos and documents, then send it for review.</Muted>
      <View style={{ height: 12 }} />
      <Message text={message} tone="error" />

      <Card>
        <Input label="Make" value={make} onChangeText={(text) => { setMake(text); setGuide(null); }} placeholder="Toyota" />
        <Input label="Model" value={model} onChangeText={(text) => { setModel(text); setGuide(null); }} placeholder="Corolla" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Input label="Year" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} />
          </View>
          <View style={{ flex: 1 }}>
            <Input label="Seats" value={seats} onChangeText={setSeats} keyboardType="number-pad" maxLength={2} />
          </View>
        </View>
        <Input label="Number plate" value={plate} onChangeText={setPlate} autoCapitalize="characters" autoCorrect={false} placeholder="KDA 123A" />
        <Input label="Colour (optional)" value={color} onChangeText={setColor} />

        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Gearbox</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {GEARBOXES.map((value) => (
            <Chip key={value} text={value} selected={value === transmission} onPress={() => setTransmission(value)} />
          ))}
        </View>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Fuel</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {FUELS.map((value) => (
            <Chip key={value} text={value} selected={value === fuel} onPress={() => setFuel(value)} />
          ))}
        </View>
      </Card>

      <Card>
        <Input label="Currency (3 letters)" value={currency} onChangeText={(text) => { setCurrency(text); setGuide(null); }} autoCapitalize="characters" maxLength={3} autoCorrect={false} />

        <Button title="What do similar cars charge?" kind="ghost" loading={checking} disabled={!canCheck} onPress={() => void checkPrices()} />
        {guide ? (
          guide.scope === 'none' || guide.count === 0 ? (
            <Message text="There are no live cars in this currency to compare with yet. Set a price you think is fair." tone="info" />
          ) : (
            <View style={{ marginBottom: 8 }}>
              <Message
                text={`Compared with ${guide.count} ${SCOPE_TEXT[guide.scope] ?? 'similar cars'}: from ${formatMoney(guide.minMinor ?? 0, guide.currency)} to ${formatMoney(guide.maxMinor ?? 0, guide.currency)} per day, typically ${formatMoney(guide.medianMinor ?? 0, guide.currency)}.`}
                tone="ok"
              />
              {guide.suggestedMinor !== null ? (
                <Button title={`Use ${formatMoney(guide.suggestedMinor, guide.currency)} per day`} kind="ghost" onPress={() => setPrice(String(guide.suggestedMinor! / 100))} />
              ) : null}
            </View>
          )
        ) : null}

        <Input label="Price per day" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="5000" />
        <Input label="Refundable deposit (optional)" value={deposit} onChangeText={setDeposit} keyboardType="decimal-pad" placeholder="20000" />
        <Input label="Description (optional)" value={description} onChangeText={setDescription} multiline maxLength={2000} style={{ minHeight: 80 }} />
        <Muted>Via Nostra keeps a commission from each rental. You see your share on every booking.</Muted>
      </Card>

      <Button
        title="Create the car"
        loading={busy}
        disabled={!make.trim() || !model.trim() || !year.trim() || !plate.trim() || !price.trim()}
        onPress={() => void create()}
      />
    </ScrollView>
  );
}

// File: mobile/src/screens/NewCarScreen.tsx
// END OF FILE