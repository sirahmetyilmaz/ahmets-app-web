import { TakvimPageView } from './TakvimPageView';
import { useTakvimPageController } from './useTakvimPageController';

export function TakvimPage() {
  const controller = useTakvimPageController();
  return <TakvimPageView {...controller} />;
}
