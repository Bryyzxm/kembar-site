"""Check the checked-in, closed-by-default Worker templates without opening a network connection."""
from pathlib import Path
import tomllib
import unittest

ROOT = Path(__file__).resolve().parents[1]


def read(name):
    with (ROOT / name).open('rb') as file:
        return tomllib.load(file)


class ReleaseConfig(unittest.TestCase):
    def test_environment_boundaries(self):
        production = read('wrangler.toml')
        staging = read('wrangler.staging.example.toml')
        local = read('wrangler.local.toml')
        for config, site in [(production, 'https://kembar.web.id'),
                             (staging, 'https://staging.kembar.web.id'),
                             (local, 'http://127.0.0.1:8779')]:
            with self.subTest(worker=config['name']):
                live = config is production
                values = config['vars']
                self.assertEqual(values['SITE'], site)
                self.assertEqual(values['ALLOWED_ORIGIN'], site)
                self.assertEqual(values['DOKU_IS_PRODUCTION'], 'true' if live else 'false')
                self.assertEqual(values['POLAR_ENVIRONMENT'], 'production' if live else 'sandbox')
                self.assertEqual(values['SALES_PAUSED'], 'true')
                self.assertEqual(values['CHECKOUT_DISABLED'], 'true')
                self.assertEqual(values['DOKU_METHODS_15M'], '')
                self.assertNotIn('LEGACY_CHECKOUT', values)
                for key in ('DOKU_FINISH_URL', 'POLAR_SUCCESS_URL', 'POLAR_RETURN_URL'):
                    if key in values:
                        self.assertTrue(values[key].startswith(site + '/'), key)
                self.assertEqual(config['d1_databases'][0]['binding'], 'DB')
                self.assertEqual(config['r2_buckets'][0]['binding'], 'INSTALLERS')
                if not live:
                    self.assertNotEqual(config['name'], production['name'])
                    self.assertNotEqual(config['d1_databases'][0]['database_id'],
                                        production['d1_databases'][0]['database_id'])
                    self.assertNotEqual(config['r2_buckets'][0]['bucket_name'],
                                        production['r2_buckets'][0]['bucket_name'])

    def test_legacy_catalog(self):
        values = read('wrangler.toml')['vars']
        self.assertNotIn('PRICE_IDR', values)
        self.assertTrue(values['POLAR_PRODUCT_ID'])
        self.assertEqual(values['POLAR_PRICE_CENTS'], '1900')
        self.assertEqual(values['POLAR_CURRENCY'], 'usd')


if __name__ == '__main__':
    unittest.main()
