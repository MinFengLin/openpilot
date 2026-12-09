import unittest

from dragonpilot.dashy.parking_city import city_at


class TestParkingCity(unittest.TestCase):
  def test_taipei_enclave_and_new_taipei(self):
    for latitude, longitude, city in (
      (25.064013, 121.576236, 'Taipei'),
      (24.9873315, 121.5627715, 'Taipei'),
      (25.07028, 121.49694, 'NewTaipei'),
      (25.0902509, 121.4452213, 'NewTaipei'),
    ):
      with self.subTest(city=city, latitude=latitude, longitude=longitude):
        self.assertEqual(city_at(latitude, longitude), city)

  def test_unsupported_city_and_offshore_position(self):
    self.assertIsNone(city_at(24.9936, 121.301))  # Taoyuan
    self.assertIsNone(city_at(25.128, 121.74))  # Keelung
    self.assertIsNone(city_at(25.1, 122.0))
