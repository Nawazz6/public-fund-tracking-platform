import { useEffect, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  getCitiesForState,
  getDistrictsForState,
  INDIA_STATES,
} from '@/data/indiaLocations';

const OTHER_OPTION = '__OTHER__';

export interface IndiaLocationFieldsProps {
  idPrefix: string;
  stateValue: string;
  cityValue: string;
  districtValue: string;
  onStateChange: (value: string) => void;
  onCityChange: (value: string) => void;
  onDistrictChange: (value: string) => void;
  stateError?: string;
  cityError?: string;
  districtError?: string;
  disabled?: boolean;
}

/**
 * Cascading Indian location selector:
 * State / UT -> District & City dropdowns filtered to the chosen state,
 * with an "Other (enter manually)" fallback for smaller towns or custom regions.
 */
export function IndiaLocationFields({
  idPrefix,
  stateValue,
  cityValue,
  districtValue,
  onStateChange,
  onCityChange,
  onDistrictChange,
  stateError,
  cityError,
  districtError,
  disabled = false,
}: IndiaLocationFieldsProps) {
  const isKnownState = INDIA_STATES.includes(stateValue);
  const districts = useMemo(
    () => (isKnownState ? getDistrictsForState(stateValue) : []),
    [isKnownState, stateValue],
  );
  const cities = useMemo(
    () => (isKnownState ? getCitiesForState(stateValue) : []),
    [isKnownState, stateValue],
  );

  const [customCityMode, setCustomCityMode] = useState(
    () => Boolean(cityValue) && isKnownState && !cities.includes(cityValue),
  );
  const [customDistrictMode, setCustomDistrictMode] = useState(
    () => Boolean(districtValue) && isKnownState && !districts.includes(districtValue),
  );

  // Sync custom mode when opening Edit dialog for an existing project with non-listed values.
  useEffect(() => {
    if (!isKnownState) {
      setCustomCityMode(false);
      setCustomDistrictMode(false);
      return;
    }
    if (cityValue && !cities.includes(cityValue)) {
      setCustomCityMode(true);
    }
    if (districtValue && !districts.includes(districtValue)) {
      setCustomDistrictMode(true);
    }
  }, [stateValue, cityValue, districtValue, isKnownState, cities, districts]);

  function handleStateSelect(nextState: string) {
    onStateChange(nextState);
    setCustomCityMode(false);
    setCustomDistrictMode(false);
    onCityChange('');
    onDistrictChange('');
  }

  function handleCitySelect(nextValue: string) {
    if (nextValue === OTHER_OPTION) {
      setCustomCityMode(true);
      onCityChange('');
      return;
    }
    setCustomCityMode(false);
    onCityChange(nextValue);
  }

  function handleDistrictSelect(nextValue: string) {
    if (nextValue === OTHER_OPTION) {
      setCustomDistrictMode(true);
      onDistrictChange('');
      return;
    }
    setCustomDistrictMode(false);
    onDistrictChange(nextValue);
  }

  const citySelectValue = customCityMode
    ? OTHER_OPTION
    : cities.includes(cityValue)
      ? cityValue
      : '';
  const districtSelectValue = customDistrictMode
    ? OTHER_OPTION
    : districts.includes(districtValue)
      ? districtValue
      : '';

  return (
    <div className="flex flex-col gap-4">
      {/* State / UT & City */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-state`}>State / UT</Label>
          <Select
            value={isKnownState ? stateValue : ''}
            onValueChange={handleStateSelect}
            disabled={disabled}
          >
            <SelectTrigger
              id={`${idPrefix}-state`}
              aria-invalid={Boolean(stateError)}
            >
              <SelectValue placeholder="Select state or UT" />
            </SelectTrigger>
            <SelectContent>
              {INDIA_STATES.map((st) => (
                <SelectItem key={st} value={st}>
                  {st}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {stateError ? <p className="text-xs text-danger">{stateError}</p> : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-city`}>City</Label>
          <Select
            value={citySelectValue}
            onValueChange={handleCitySelect}
            disabled={disabled || !isKnownState}
          >
            <SelectTrigger
              id={`${idPrefix}-city`}
              aria-invalid={Boolean(cityError) && !customCityMode}
            >
              <SelectValue
                placeholder={isKnownState ? 'Select city' : 'Select a state first'}
              />
            </SelectTrigger>
            <SelectContent>
              {cities.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
              <SelectItem value={OTHER_OPTION}>Other (enter manually)</SelectItem>
            </SelectContent>
          </Select>
          {customCityMode ? (
            <Input
              id={`${idPrefix}-city-custom`}
              value={cityValue}
              onChange={(e) => onCityChange(e.target.value)}
              placeholder="Enter city or town name"
              aria-label="Custom city name"
              aria-invalid={Boolean(cityError)}
              disabled={disabled}
            />
          ) : null}
          {cityError ? <p className="text-xs text-danger">{cityError}</p> : null}
        </div>
      </div>

      {/* District / region */}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-region`}>District / region</Label>
        <Select
          value={districtSelectValue}
          onValueChange={handleDistrictSelect}
          disabled={disabled || !isKnownState}
        >
          <SelectTrigger
            id={`${idPrefix}-region`}
            aria-invalid={Boolean(districtError) && !customDistrictMode}
          >
            <SelectValue
              placeholder={isKnownState ? 'Select district' : 'Select a state first'}
            />
          </SelectTrigger>
          <SelectContent>
            {districts.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
            <SelectItem value={OTHER_OPTION}>Other (enter manually)</SelectItem>
          </SelectContent>
        </Select>
        {customDistrictMode ? (
          <Input
            id={`${idPrefix}-region-custom`}
            value={districtValue}
            onChange={(e) => onDistrictChange(e.target.value)}
            placeholder="Enter district or region name"
            aria-label="Custom district name"
            aria-invalid={Boolean(districtError)}
            disabled={disabled}
          />
        ) : null}
        {districtError ? <p className="text-xs text-danger">{districtError}</p> : null}
      </div>
    </div>
  );
}
