import SwiftUI

/// Shown for 1.5 seconds on launch: logo centered, app name at the bottom.
struct SplashView: View {
    var body: some View {
        ZStack {
            Image("Logo")
                .resizable().scaledToFit().frame(width: 140, height: 140)
                .clipShape(RoundedRectangle(cornerRadius: 32, style: .continuous))
                .accessibilityHidden(true)
            VStack {
                Spacer()
                Text("Ledger")
                    .font(.largeTitle.weight(.bold))
                    .foregroundStyle(Palette.text)
                    .padding(.bottom, 56)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .velaBackground()
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Ledger")
    }
}
