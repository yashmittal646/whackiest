# Kept whole when the release build shrinks and renames code (R8). MediaPipe reads its settings classes
# (protobuf messages) by their field names, so renaming them breaks the pose and face models with errors
# like "Field platform_ for sq1 not found". These rules travel with this module into the app.
-keep class com.google.mediapipe.** { *; }
-keep class * extends com.google.protobuf.GeneratedMessageLite { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn com.google.mediapipe.**
-dontwarn com.google.protobuf.**
# MediaPipe logs through Flogger, which finds its backend by class name ("No logging platforms found" otherwise,
# shown in the app as "The posture model could not start").
-keep class com.google.common.flogger.** { *; }
-dontwarn com.google.common.flogger.**
