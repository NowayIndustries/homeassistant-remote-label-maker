// Demo project, shown with "load the example project". Generic Home Assistant-style remotes.
globalThis.LM_EXAMPLE = {
  format: 'label-maker-project',
  version: 1,
  name: 'Example remotes',
  labels: [
    {
      name: 'Living room', remote: 'ikea-e1810',
      buttons: {
        top: { actions: { press: 'Brighter', hold: 'Keep brightening' } },
        bottom: { actions: { press: 'Dimmer', hold: 'Keep dimming' } },
        left: { icon: 'evening', actions: { press: 'Evening scene' } },
        right: { icon: 'house_off', actions: { press: 'All lights in the house off' } },
        centre: { actions: { press: 'Room on/off', double: 'Room off' } },
      },
    },
    {
      name: 'Bedroom', remote: 'ikea-e1810',
      buttons: {
        top: { actions: { press: 'Brighter', hold: 'Keep brightening' } },
        bottom: { actions: { press: 'Dimmer', hold: 'Keep dimming' } },
        left: { icon: 'goodnight', actions: { press: 'Goodnight: everything off after 30 s' } },
        right: { icon: 'mdi:blinds', actions: { press: 'Blinds open/close' } },
        centre: { actions: { press: 'Room on/off' } },
      },
    },
    {
      name: 'Office', remote: 'ikea-styrbar',
      buttons: {
        top: { actions: { press: 'Desk lamp on / brighter', hold: 'Brighter' } },
        bottom: { actions: { press: 'Desk lamp off', hold: 'Dimmer' } },
        left: { icon: 'mdi:fan-off', actions: { press: 'Fan off' } },
        right: { icon: 'mdi:fan', actions: { press: 'Fan on', hold: 'Fan faster' } },
      },
    },
    {
      name: 'Speaker', remote: 'hue-tap-dial',
      buttons: {
        1: { icon: 'play_pause', actions: { press: 'Play / pause' } },
        2: { icon: 'mdi:television', actions: { press: 'TV on/off' } },
        3: { icon: 'previous_double', actions: { press: 'Previous track' } },
        4: { icon: 'next_double', actions: { press: 'Next track' } },
        dial: { actions: { turn: 'Volume' } },
      },
    },
    {
      name: 'Couch', remote: 'ikea-bilresa',
      buttons: {
        ch1: { actions: { wheel: 'Lights dimmer/brighter', press: 'Lights on/off' } },
        ch2: { actions: { wheel: 'Volume', press: 'Play / pause', double: 'Next track' } },
        ch3: { actions: { wheel: 'Curtains further open/closed', press: 'Open / close' } },
      },
    },
  ],
};
