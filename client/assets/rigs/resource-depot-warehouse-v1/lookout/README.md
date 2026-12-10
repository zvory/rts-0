# Resource Depot rooftop lookout sprites

User approved both local ImageGen candidates shown in the three-state Lab comparison. The original
depot remains the style reference. The first edit used the original depot with transparent padding
and tower-guide.png. The second edit used tower-raw.png and prepared-guide.png to remove the tower.
The exact ordered prompts and model inputs are retained here. Built-in ImageGen did not report a
model identifier.

Run pack.py with NumPy and Pillow to regenerate the atlas. The two 640px rows in the atlas are the
prepared and installed variants, each with fixed color and grayscale team paint. They share the
origin (320,448) and the depot's existing pixels-per-world-unit scale. The original depot renderer
continues to own the ground shadow and soil.
