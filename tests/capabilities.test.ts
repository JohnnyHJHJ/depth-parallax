import { chooseWorkingSize } from '../src/platform/capabilities';

test('large photo downscaled to 1536 long side', () => expect(chooseWorkingSize(8064, 6048, { isIOS: false, deviceMemory: 8 })).toEqual({ w: 1536, h: 1152 }));
test('iOS capped at 1024', () => expect(chooseWorkingSize(4032, 3024, { isIOS: true })).toEqual({ w: 1024, h: 768 }));
test('low memory capped at 1024', () => expect(chooseWorkingSize(3000, 4000, { isIOS: false, deviceMemory: 4 })).toEqual({ w: 768, h: 1024 }));
test('small photo not upscaled', () => expect(chooseWorkingSize(800, 600, { isIOS: false })).toEqual({ w: 800, h: 600 }));
test('extreme panorama keeps at least 1px short side', () => expect(chooseWorkingSize(20000, 5, { isIOS: false })).toEqual({ w: 1536, h: 1 }));
