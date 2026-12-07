export interface IShippingProvider {
  /**
   * Létrehoz egy szállítási azonosítót (Tracker) a szolgáltatónál.
   * Tesztelésnél szimulálja a csomag feladását.
   */
  createTracker(
    orderId: string,
  ): Promise<{ trackingCode: string; trackerId: string }>;
}
