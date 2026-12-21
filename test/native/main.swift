import TurnProbe

enum ReplayError: Error { case invalidCatalog, invalidReceipt }

// One native turn per replay. Keep the handle local to its owner.
func replay() throws {
    let limits = CommandLine.arguments[1]
    guard let catalog = readLine(),
          let turn = limits.withCString({ config in
              catalog.withCString { turn_configured(config, limits.utf8.count, $0, catalog.utf8.count, false) }
          })
    else { throw ReplayError.invalidCatalog }
    defer { turn_close(turn) }
    while let input = readLine() {
        guard let output = input.withCString({ turn_step(turn, $0, input.utf8.count) })
        else { throw ReplayError.invalidReceipt }
        print(String(cString: output))
    }
}

try replay()
