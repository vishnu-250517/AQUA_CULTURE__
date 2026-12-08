/*
 * AquaPulse — ESP32 / Arduino Water Quality Telemetry Sketch
 *
 * Reads Temperature (°C) (e.g., DS18B20) and TDS (ppm) (analog TDS sensor)
 * and emits line-delimited telemetry over USB Serial at 115200 baud.
 *
 * Compatible with AquaPulse Web Serial Dashboard:
 *   - JSON format:       {"temp":28.40,"tds":342}
 *   - Key-Value format:  temp:28.40,tds:342
 */

// Uncomment if using DS18B20 + OneWire + DallasTemperature:
// #include <OneWire.h>
// #include <DallasTemperature.h>
// #define ONE_WIRE_BUS 4
// OneWire oneWire(ONE_WIRE_BUS);
// DallasTemperature sensors(&oneWire);

const int TDS_PIN = 34;          // ESP32 ADC pin (use A0 on Arduino Uno/Nano)
const float VREF = 3.3;          // 3.3V for ESP32, 5.0V for Arduino Uno
const int ADC_RES = 4095;        // 4095 for ESP32 (12-bit), 1023 for Arduino Uno (10-bit)
const bool USE_JSON_FORMAT = true;

void setup() {
  Serial.begin(115200);
  // sensors.begin();
  delay(500);
  Serial.println("[BOOT] AquaPulse Sensor Node Ready");
}

float readTemperatureC() {
  // Replace with actual DS18B20 reading:
  // sensors.requestTemperatures();
  // return sensors.getTempCByIndex(0);
  return 27.80;
}

float readTdsPpm(float temperatureC) {
  int rawAdc = analogRead(TDS_PIN);
  float voltage = rawAdc * (VREF / (float)ADC_RES);

  // Temperature compensation (2% per °C relative to 25°C)
  float compensationCoeff = 1.0 + 0.02 * (temperatureC - 25.0);
  float compensatedVoltage = voltage / compensationCoeff;

  // Standard Gravity TDS polynomial conversion
  float tdsValue = (133.42 * pow(compensatedVoltage, 3)
                  - 255.86 * pow(compensatedVoltage, 2)
                  + 857.39 * compensatedVoltage) * 0.5;

  return tdsValue < 0 ? 0.0 : tdsValue;
}

void loop() {
  float tempC = readTemperatureC();
  float tdsPpm = readTdsPpm(tempC);

  if (USE_JSON_FORMAT) {
    Serial.print("{\"temp\":");
    Serial.print(tempC, 2);
    Serial.print(",\"tds\":");
    Serial.print(tdsPpm, 1);
    Serial.println("}");
  } else {
    Serial.print("temp:");
    Serial.print(tempC, 2);
    Serial.print(",tds:");
    Serial.println(tdsPpm, 1);
  }

  delay(1000); // 1 Hz telemetry rate
}
