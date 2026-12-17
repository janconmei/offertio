import { describe, expect, it } from 'vitest';
import { catalogItemFromLine, filterCatalog, pickerQuantity } from './catalog-picker';

const item = (name: string, description: string | null = null, sku: string | null = null) => ({
	name,
	description,
	sku
});

describe('filterCatalog()', () => {
	const items = [item('Beratung', 'Workshop vor Ort'), item('Hosting', null, 'HST-01')];

	it('returns everything without a query', () => {
		expect(filterCatalog(items, '  ')).toHaveLength(2);
	});
	it('searches name, description and sku without regard to case', () => {
		expect(filterCatalog(items, 'BERAT').map((i) => i.name)).toEqual(['Beratung']);
		expect(filterCatalog(items, 'workshop').map((i) => i.name)).toEqual(['Beratung']);
		expect(filterCatalog(items, 'hst').map((i) => i.name)).toEqual(['Hosting']);
	});
	it('needs every word to match', () => {
		expect(filterCatalog(items, 'beratung ort')).toHaveLength(1);
		expect(filterCatalog(items, 'beratung hosting')).toHaveLength(0);
	});
});

describe('pickerQuantity()', () => {
	it('reads Swiss input with two decimals', () => {
		expect(pickerQuantity('2')).toBe(2);
		expect(pickerQuantity('1,5')).toBe(1.5);
		expect(pickerQuantity('1.256')).toBe(1.26);
	});
	it('rejects what cannot be a quantity', () => {
		expect(pickerQuantity('')).toBeNull();
		expect(pickerQuantity('abc')).toBeNull();
		expect(pickerQuantity('0')).toBeNull();
		expect(pickerQuantity('-1')).toBeNull();
	});
});

describe('catalogItemFromLine()', () => {
	const line = {
		name: ' Beratung\n',
		description: ' ',
		unit: 'hour',
		unitPrice: '120.50',
		vatRate: '8.1'
	};
	const options = { withVat: true, defaultVatRate: 8.1 };

	it('builds a service from an hourly line', () => {
		expect(catalogItemFromLine(line, options)).toEqual({
			name: 'Beratung',
			description: null,
			type: 'service',
			unit: 'hour',
			unitPrice: 12050,
			vatRate: 8.1,
			sku: null,
			isActive: true
		});
	});
	it('calls goods a product', () => {
		expect(catalogItemFromLine({ ...line, unit: 'piece' }, options)?.type).toBe('product');
	});
	it('uses the default rate when the document has no VAT or an old rate', () => {
		expect(
			catalogItemFromLine({ ...line, vatRate: '0' }, { ...options, withVat: false })?.vatRate
		).toBe(8.1);
		expect(catalogItemFromLine({ ...line, vatRate: '7.7' }, options)?.vatRate).toBe(8.1);
	});
	it('needs a name and a valid price', () => {
		expect(catalogItemFromLine({ ...line, name: ' ' }, options)).toBeNull();
		expect(catalogItemFromLine({ ...line, unitPrice: '' }, options)).toBeNull();
		expect(catalogItemFromLine({ ...line, unitPrice: '-5' }, options)).toBeNull();
	});
});
