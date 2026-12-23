# 用 Godot 4.2.1 在项目根目录下重建浏览器测试的参考图。
extends SceneTree

func _initialize():
    call_deferred("capture")

func capture():
    var viewport := SubViewport.new()
    viewport.size = Vector2i(100, 100)
    viewport.transparent_bg = true
    viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
    root.add_child(viewport)
    var planet = preload("res://Planets/NoAtmosphere/NoAtmosphere.tscn").instantiate()
    viewport.add_child(planet)
    planet.override_time = true
    planet.set_seed(731)
    planet.set_pixels(100.0)
    planet.position = Vector2.ZERO
    planet.set_dither(true)
    planet.set_custom_time(0.0)
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var img = viewport.get_texture().get_image()
    if not img.get_used_rect().has_area():
        push_error("没有渲染出有效行星")
        quit(1)
        return
    quit(img.save_png("res://web/tests/no-atmosphere.png"))
