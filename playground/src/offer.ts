import { Component, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { ui } from './ui-language';
import type { Trace } from './trace';

@Component({
  selector: 'app-offer',
  imports: [MatButton],
  templateUrl: './offer.html',
})
export class Offer {
  readonly t = ui.text;
  readonly booking =
    input.required<Pick<NonNullable<Trace['booking']>, 'saved' | 'total' | 'previous' | 'from' | 'to'>>();
  readonly active = input(true);
  readonly busy = input.required<boolean>();
  readonly decision = output<boolean>();
}
