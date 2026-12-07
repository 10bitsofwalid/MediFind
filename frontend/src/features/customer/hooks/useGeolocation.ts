// frontend/src/features/customer/hooks/useGeolocation.ts
import { useState, useCallback, useRef } from 'react';
import { reverseGeocodeLocation } from '../utils/geoUtils';

export interface GeolocationState {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  locationName: string | null;
  isResolvingName: boolean;
  isLoading: boolean;
  error: string | null;
  permissionDenied: boolean;
}

export function useGeolocation() {
  const [state, setState] = useState<GeolocationState>({
    latitude: null,
    longitude: null,
    accuracy: null,
    locationName: null,
    isResolvingName: false,
    isLoading: false,
    error: null,
    permissionDenied: false,
  });
  const reqSeqRef = useRef<number>(0);

  const requestLocation = useCallback(
    (
      onSuccess?: (coords: { lat: number; lng: number; locationName?: string }) => void,
      onError?: (err: string) => void
    ) => {
      const seq = ++reqSeqRef.current;

      if (!navigator.geolocation) {
        const errMsg = 'Geolocation is not supported by your browser. Please enter your area manually.';
        setState({
          latitude: null,
          longitude: null,
          accuracy: null,
          locationName: null,
          isResolvingName: false,
          isLoading: false,
          error: errMsg,
          permissionDenied: false,
        });
        if (onError) onError(errMsg);
        return;
      }

      setState((prev) => ({
        ...prev,
        isLoading: true,
        error: null,
        permissionDenied: false,
      }));

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          if (seq !== reqSeqRef.current) return;
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          const accuracy = position.coords.accuracy;

          setState({
            latitude: lat,
            longitude: lng,
            accuracy,
            locationName: null,
            isResolvingName: true,
            isLoading: false,
            error: null,
            permissionDenied: false,
          });

          const resolvedName = await reverseGeocodeLocation(lat, lng);
          if (seq !== reqSeqRef.current) return;

          setState((prev) => ({
            ...prev,
            locationName: resolvedName,
            isResolvingName: false,
          }));

          if (onSuccess) onSuccess({ lat, lng, locationName: resolvedName });
        },
        (error) => {
          if (seq !== reqSeqRef.current) return;
          let errMsg = 'Unable to determine your location. Please enter your area manually.';
          let isDenied = false;

          switch (error.code) {
            case error.PERMISSION_DENIED:
              errMsg = 'Location permission was denied. Please type your area name (e.g. Dhanmondi, Dhaka).';
              isDenied = true;
              break;
            case error.POSITION_UNAVAILABLE:
              errMsg = 'GPS signal unavailable. Please type your area name manually.';
              break;
            case error.TIMEOUT:
              errMsg = 'Location request timed out. Please type your area name manually.';
              break;
          }

          setState({
            latitude: null,
            longitude: null,
            accuracy: null,
            locationName: null,
            isResolvingName: false,
            isLoading: false,
            error: errMsg,
            permissionDenied: isDenied,
          });

          if (onError) onError(errMsg);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        }
      );
    },
    []
  );

  const clearLocation = useCallback(() => {
    reqSeqRef.current += 1;
    setState({
      latitude: null,
      longitude: null,
      accuracy: null,
      locationName: null,
      isResolvingName: false,
      isLoading: false,
      error: null,
      permissionDenied: false,
    });
  }, []);

  const clearLocationError = useCallback(() => {
    setState((prev) => ({ ...prev, error: null }));
  }, []);

  return {
    ...state,
    requestLocation,
    clearLocation,
    clearLocationError,
  };
}
