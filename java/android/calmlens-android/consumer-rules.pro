# The Java SDK's server client and its java.net.http transport are JVM-only: the app client loads
# them only after finding java.net.http, so Android never does. Tell R8 they're missing on purpose.
-dontwarn java.net.http.**
-dontwarn java.lang.System$Logger
-dontwarn java.lang.System$Logger$Level
-dontwarn java.lang.Runtime$Version
# Named by an annotation for apps that use Jackson, which the SDK doesn't need.
-dontwarn com.fasterxml.jackson.annotation.JsonIgnore
